package handlers

import (
	"net/url"
	"strings"
	"testing"

	"github.com/openpost/backend/internal/platform"
)

func TestMetaPublishOnlyOAuthWorkspace(t *testing.T) {
	const env = "OPENPOST_META_PUBLISH_ONLY_WORKSPACE_ID"
	const pilot = "pilot-workspace"
	adapter := platform.NewFacebookAdapter("test-app", "", "https://example.test/callback")
	for _, tc := range []struct {
		setting      string
		workspace    string
		wantsMessage bool
	}{
		{"", pilot, true},
		{pilot, "other-workspace", true},
		{pilot, pilot, false},
	} {
		t.Setenv(env, tc.setting)
		raw := providerAuthURLForWorkspace(adapter, "test-state", tc.workspace)
		authURL, err := url.Parse(raw)
		if err != nil {
			t.Fatal(err)
		}
		hasMessages := strings.Contains(authURL.Query().Get("scope"), "pages_messaging")
		if hasMessages != tc.wantsMessage {
			t.Errorf("workspace %q, configured %q: messaging scope present = %t", tc.workspace, tc.setting, hasMessages)
		}
	}
}
