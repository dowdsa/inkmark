package main

import (
	"context"
	cryptorand "crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

type AdminSessionStore interface {
	Create(ctx context.Context, username string) (token string, expiresAt time.Time, err error)
	Validate(ctx context.Context, token string) (username string, ok bool, err error)
	Delete(ctx context.Context, token string) error
	DeleteAll(ctx context.Context) error
}

type RedisSessionStore struct {
	client *redis.Client
	ttl    time.Duration
	prefix string
}

func NewRedisSessionStore(client *redis.Client, ttl time.Duration) *RedisSessionStore {
	return NewRedisSessionStoreWithPrefix(client, ttl, "inkmark:admin:session:")
}

// 测试用自己的前缀，避免 DeleteAll 扫到并清掉线上管理员会话
func NewRedisSessionStoreWithPrefix(client *redis.Client, ttl time.Duration, prefix string) *RedisSessionStore {
	return &RedisSessionStore{client: client, ttl: ttl, prefix: prefix}
}

func (s *RedisSessionStore) sessionKey(token string) string {
	sum := sha256.Sum256([]byte(token))
	return s.prefix + hex.EncodeToString(sum[:])
}

func (s *RedisSessionStore) Create(ctx context.Context, username string) (string, time.Time, error) {
	if s.ttl <= 0 {
		return "", time.Time{}, errors.New("会话 TTL 必须大于 0")
	}
	if s.prefix == "" {
		return "", time.Time{}, errors.New("会话前缀不能为空")
	}
	raw := make([]byte, 32)
	n, err := cryptorand.Read(raw)
	if err != nil {
		return "", time.Time{}, err
	}
	if n != len(raw) {
		return "", time.Time{}, errors.New("生成会话 Token 失败")
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	if err := s.client.Set(ctx, s.sessionKey(token), username, s.ttl).Err(); err != nil {
		return "", time.Time{}, err
	}
	return token, time.Now().UTC().Add(s.ttl), nil
}

func (s *RedisSessionStore) Validate(ctx context.Context, token string) (string, bool, error) {
	if token == "" {
		return "", false, nil
	}
	username, err := s.client.Get(ctx, s.sessionKey(token)).Result()
	if errors.Is(err, redis.Nil) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	return username, true, nil
}

func (s *RedisSessionStore) Delete(ctx context.Context, token string) error {
	if token == "" {
		return nil
	}
	return s.client.Del(ctx, s.sessionKey(token)).Err()
}

func escapeGlob(value string) string {
	var b strings.Builder
	for _, r := range value {
		switch r {
		case '*', '?', '[', ']', '\\':
			b.WriteByte('\\')
		}
		b.WriteRune(r)
	}
	return b.String()
}

func (s *RedisSessionStore) DeleteAll(ctx context.Context) error {
	if s.prefix == "" {
		return errors.New("会话前缀不能为空")
	}
	pattern := escapeGlob(s.prefix) + "*"
	var cursor uint64
	for {
		keys, next, err := s.client.Scan(ctx, cursor, pattern, 100).Result()
		if err != nil {
			return err
		}
		if len(keys) > 0 {
			if err := s.client.Del(ctx, keys...).Err(); err != nil {
				return err
			}
		}
		cursor = next
		if cursor == 0 {
			return nil
		}
	}
}
