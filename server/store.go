package main

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type Feedback struct {
	ID         int64     `json:"id"`
	Kind       string    `json:"kind"`
	Title      string    `json:"title"`
	Content    string    `json:"content"`
	Contact    string    `json:"contact"`
	AppVersion string    `json:"appVersion"`
	Platform   string    `json:"platform"`
	PageURL    string    `json:"pageUrl"`
	Status     string    `json:"status"`
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

type NewFeedback struct {
	Kind       string
	Title      string
	Content    string
	Contact    string
	AppVersion string
	Platform   string
	PageURL    string
}

type FeedbackStore interface {
	Create(ctx context.Context, input NewFeedback) (int64, error)
	List(ctx context.Context, status string, limit, offset int) ([]Feedback, int64, error)
	UpdateStatus(ctx context.Context, id int64, status string) (bool, error)
}

type AdminUser struct {
	ID           int64
	Username     string
	PasswordHash string
}

type AdminUserStore interface {
	FindAdmin(ctx context.Context, username string) (AdminUser, error)
	UpsertAdmin(ctx context.Context, username, passwordHash string) error
}

type MySQLStore struct {
	db *sql.DB
}

func (s *MySQLStore) Create(ctx context.Context, input NewFeedback) (int64, error) {
	res, err := s.db.ExecContext(ctx,
		`INSERT INTO feedbacks (kind, title, content, contact, app_version, platform, page_url)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		input.Kind, input.Title, input.Content, input.Contact, input.AppVersion, input.Platform, input.PageURL,
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

func (s *MySQLStore) List(ctx context.Context, status string, limit, offset int) ([]Feedback, int64, error) {
	where := ""
	args := []any{}
	if status != "" {
		where = " WHERE status = ?"
		args = append(args, status)
	}

	var total int64
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM feedbacks`+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	query := `SELECT id, kind, title, content, contact, app_version, platform, page_url, status, created_at, updated_at
		FROM feedbacks` + where + ` ORDER BY id DESC LIMIT ? OFFSET ?`
	rows, err := s.db.QueryContext(ctx, query, append(args, limit, offset)...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	items := make([]Feedback, 0, limit)
	for rows.Next() {
		var f Feedback
		if err := rows.Scan(&f.ID, &f.Kind, &f.Title, &f.Content, &f.Contact, &f.AppVersion, &f.Platform, &f.PageURL, &f.Status, &f.CreatedAt, &f.UpdatedAt); err != nil {
			return nil, 0, err
		}
		items = append(items, f)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

func (s *MySQLStore) UpdateStatus(ctx context.Context, id int64, status string) (bool, error) {
	res, err := s.db.ExecContext(ctx, `UPDATE feedbacks SET status = ? WHERE id = ?`, status, id)
	if err != nil {
		return false, err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	if affected > 0 {
		return true, nil
	}
	var exists int
	err = s.db.QueryRowContext(ctx, `SELECT 1 FROM feedbacks WHERE id = ?`, id).Scan(&exists)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func (s *MySQLStore) FindAdmin(ctx context.Context, username string) (AdminUser, error) {
	var user AdminUser
	err := s.db.QueryRowContext(ctx, `SELECT id, username, password_hash FROM admin_users WHERE username = ?`, username).
		Scan(&user.ID, &user.Username, &user.PasswordHash)
	return user, err
}

func (s *MySQLStore) UpsertAdmin(ctx context.Context, username, passwordHash string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO admin_users (username, password_hash) VALUES (?, ?)
		 ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)`,
		username, passwordHash)
	return err
}

func (s *MySQLStore) CountAdminsExcept(ctx context.Context, username string) (int, error) {
	var count int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM admin_users WHERE username <> ?`, username).Scan(&count)
	return count, err
}

func (s *MySQLStore) DeleteAdminsExcept(ctx context.Context, username string) (int64, error) {
	res, err := s.db.ExecContext(ctx, `DELETE FROM admin_users WHERE username <> ?`, username)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
