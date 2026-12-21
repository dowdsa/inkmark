package main

import (
	"bytes"
	"embed"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"path"
	"strings"
)

//go:embed admin-dist
var adminEmbed embed.FS

var adminFiles, adminFilesErr = fs.Sub(adminEmbed, "admin-dist")

func handleAdminPage(w http.ResponseWriter, r *http.Request) {
	if adminFilesErr != nil {
		http.Error(w, "admin assets unavailable", http.StatusInternalServerError)
		return
	}
	rel := strings.TrimPrefix(r.URL.Path, "/admin/")
	if rel == "" {
		rel = "index.html"
	}
	clean := strings.TrimPrefix(path.Clean("/"+rel), "/")
	if clean == "" || clean == "." {
		clean = "index.html"
	}
	data, err := fs.ReadFile(adminFiles, clean)
	if err != nil {
		// 没有扩展名的路径回退到 SPA 入口；静态资源缺失直接 404
		if strings.Contains(path.Base(clean), ".") {
			http.NotFound(w, r)
			return
		}
		data, err = fs.ReadFile(adminFiles, "index.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		clean = "index.html"
	}
	contentType := mime.TypeByExtension(path.Ext(clean))
	if contentType == "" {
		contentType = http.DetectContentType(data)
	}
	w.Header().Set("Content-Type", contentType)
	if strings.HasPrefix(clean, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-store")
	}
	if n, err := io.Copy(w, bytes.NewReader(data)); err != nil || n != int64(len(data)) {
		log.Printf("write admin asset %s: %v", clean, err)
	}
}
