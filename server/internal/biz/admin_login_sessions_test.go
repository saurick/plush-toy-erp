package biz

import (
	"context"
	"testing"
)

func TestLoginClientCategory(t *testing.T) {
	for _, tt := range []struct{ agent, want string }{
		{"Android Mobile Chrome/127.0.0.1 MicroMessenger/1", "Android · 微信"},
		{"iPhone CriOS/125 Safari/601", "iPhone · Chrome"},
		{"Windows NT 10 Chrome/120 Edg/120", "Windows · Edge"},
		{"Android SamsungBrowser/24.0 Chrome/117.0", "Android · 三星浏览器"},
		{"Linux Firefox/109", "Linux · Firefox"},
		{"PrivateDevice/12345", ""},
		{"", ""},
	} {
		ctx := WithLoginClient(context.Background(), tt.agent)
		if label, _ := ctx.Value(loginClientKey{}).(string); label != tt.want {
			t.Errorf("login client = %q want %q", label, tt.want)
		}
	}
}
