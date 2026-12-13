package main

import (
	"crypto/rand"
	"embed"
	"encoding/base64"
	"encoding/json"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

//go:embed all:dist
var dist embed.FS

const uploads = "uploads"

var (
	port   = envOr("PORT", "4321")
	idRe   = regexp.MustCompile(`^[\w-]{11}$`)
	images = map[string]string{".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".bmp": "image/bmp"}
)

type item struct {
	ID    string    `json:"id"`
	Name  string    `json:"name"`
	Size  int64     `json:"size"`
	Image bool      `json:"image"`
	Time  time.Time `json:"time"`
}

func envOr(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}

func lanIP() string {
	if h := os.Getenv("HOST"); h != "" {
		return h
	}
	c, err := net.Dial("udp", "10.255.255.255:1")
	if err != nil {
		return "127.0.0.1"
	}
	defer c.Close()
	return c.LocalAddr().(*net.UDPAddr).IP.String()
}

func isLocal(r *http.Request) bool {
	h, _, _ := net.SplitHostPort(r.RemoteAddr)
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

func localOnly(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !isLocal(r) {
			http.NotFound(w, r)
			return
		}
		h(w, r)
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func lookup(id string) (item, string, bool) {
	if !idRe.MatchString(id) {
		return item{}, "", false
	}
	dir := filepath.Join(uploads, id)
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) == 0 {
		return item{}, "", false
	}
	info, err := entries[0].Info()
	if err != nil {
		return item{}, "", false
	}
	name := entries[0].Name()
	_, img := images[strings.ToLower(filepath.Ext(name))]
	return item{id, name, info.Size(), img, info.ModTime()}, filepath.Join(dir, name), true
}

func list(w http.ResponseWriter, r *http.Request) {
	entries, _ := os.ReadDir(uploads)
	items := []item{}
	for _, e := range entries {
		if it, _, ok := lookup(e.Name()); ok {
			items = append(items, it)
		}
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Time.After(items[j].Time) })
	writeJSON(w, 200, items)
}

func upload(w http.ResponseWriter, r *http.Request) {
	name, _ := url.PathUnescape(r.Header.Get("X-Filename"))
	name = strings.TrimLeft(filepath.Base(name), ".")
	if name == "" || name == "/" {
		name = "file"
	}
	b := make([]byte, 8)
	rand.Read(b)
	id := base64.RawURLEncoding.EncodeToString(b)
	dir := filepath.Join(uploads, id)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		writeJSON(w, 500, map[string]string{"error": err.Error()})
		return
	}
	f, err := os.Create(filepath.Join(dir, name))
	if err == nil {
		_, err = io.Copy(f, r.Body)
		if cerr := f.Close(); err == nil {
			err = cerr
		}
	}
	if err != nil {
		os.RemoveAll(dir)
		writeJSON(w, 400, map[string]string{"error": "upload interrupted"})
		return
	}
	it, _, _ := lookup(id)
	writeJSON(w, 201, it)
}

func remove(w http.ResponseWriter, r *http.Request) {
	if _, _, ok := lookup(r.PathValue("id")); ok {
		os.RemoveAll(filepath.Join(uploads, r.PathValue("id")))
	}
	writeJSON(w, 200, map[string]string{})
}

func download(w http.ResponseWriter, r *http.Request) {
	it, path, ok := lookup(r.PathValue("id"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(path)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", "attachment; filename*=UTF-8''"+url.PathEscape(it.Name))
	// sendfile(2) output gets scrambled on this Mac's LAN interface; hiding *os.File forces a plain copy
	http.ServeContent(w, r, "", it.Time, struct{ io.ReadSeeker }{f})
}

func thumb(w http.ResponseWriter, r *http.Request) {
	it, path, ok := lookup(r.PathValue("id"))
	if !ok || !it.Image {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", images[strings.ToLower(filepath.Ext(it.Name))])
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeFile(w, r, path)
}

func main() {
	if err := os.MkdirAll(uploads, 0o755); err != nil {
		log.Fatal(err)
	}
	site, _ := fs.Sub(dist, "dist")
	base := "http://" + net.JoinHostPort(lanIP(), port)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/info", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, map[string]string{"base": base}) })
	mux.HandleFunc("GET /api/files", localOnly(list))
	mux.HandleFunc("POST /api/upload", localOnly(upload))
	mux.HandleFunc("DELETE /api/files/{id}", localOnly(remove))
	mux.HandleFunc("GET /t/{id}", localOnly(thumb))
	mux.HandleFunc("GET /f/{id}", download)
	mux.HandleFunc("GET /", localOnly(http.FileServerFS(site).ServeHTTP))

	log.Printf("Open on laptop: http://localhost:%s  (QRs point at %s)", port, base)
	log.Fatal(http.ListenAndServe(":"+port, mux))
}
