package main

import (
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

const adminCSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'"

func handleAdminPage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Security-Policy", adminCSP)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("Referrer-Policy", "no-referrer")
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
	file, info, err := openAdminAsset(clean)
	if err != nil {
		// 没有扩展名的路径回退到 SPA 入口；静态资源缺失直接 404
		if strings.Contains(path.Base(clean), ".") {
			http.NotFound(w, r)
			return
		}
		file, info, err = openAdminAsset("index.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		clean = "index.html"
	}
	defer file.Close()
	if contentType := mime.TypeByExtension(path.Ext(clean)); contentType != "" {
		w.Header().Set("Content-Type", contentType)
	}
	if strings.HasPrefix(clean, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-store")
	}
	if content, ok := file.(io.ReadSeeker); ok {
		http.ServeContent(w, r, path.Base(clean), info.ModTime(), content)
		return
	}
	if n, err := io.Copy(w, file); err != nil || n != info.Size() {
		log.Printf("write admin asset %s: %v", clean, err)
	}
}

func openAdminAsset(name string) (fs.File, fs.FileInfo, error) {
	file, err := adminFiles.Open(name)
	if err != nil {
		return nil, nil, err
	}
	info, err := file.Stat()
	if err != nil {
		file.Close()
		return nil, nil, err
	}
	if info.IsDir() {
		file.Close()
		return nil, nil, fs.ErrNotExist
	}
	return file, info, nil
}
