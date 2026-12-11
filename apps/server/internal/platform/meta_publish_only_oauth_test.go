package platform

import (
	"net/url"
	"strings"
	"testing"
)

func TestMetaPublishOnlyOAuthScopes(t *testing.T) {
	adapters := []struct {
		name    string
		adapter interface {
			GenerateAuthURL(string) (string, map[string]string)
			GeneratePublishOnlyAuthURL(string) (string, map[string]string)
		}
		wantScope string
		optional  string
	}{
		{
			name:      "facebook",
			adapter:   NewFacebookAdapter("app-id", "", "https://example.test/facebook"),
			wantScope: "pages_show_list,pages_read_engagement,pages_manage_posts",
			optional:  "pages_messaging",
		},
		{
			name:      "instagram via Facebook",
			adapter:   NewInstagramAdapter("app-id", "", "https://example.test/instagram"),
			wantScope: "instagram_basic,instagram_content_publish,pages_show_list,pages_read_engagement",
			optional:  "instagram_manage_messages",
		},
	}
	for _, tc := range adapters {
		t.Run(tc.name, func(t *testing.T) {
			raw, _ := tc.adapter.GenerateAuthURL("test-state")
			defaultURL, err := url.Parse(raw)
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(defaultURL.Query().Get("scope"), tc.optional) {
				t.Fatalf("default authorization must still request %s", tc.optional)
			}

			raw, _ = tc.adapter.GeneratePublishOnlyAuthURL("test-state")
			publishURL, err := url.Parse(raw)
			if err != nil {
				t.Fatal(err)
			}
			if got := publishURL.Query().Get("scope"); got != tc.wantScope {
				t.Errorf("publish-only scope = %q, want %q", got, tc.wantScope)
			}
			for _, key := range []string{"client_id", "redirect_uri", "response_type", "state"} {
				if publishURL.Query().Get(key) != defaultURL.Query().Get(key) {
					t.Errorf("%s changed in publish-only mode", key)
				}
			}
		})
	}
}
