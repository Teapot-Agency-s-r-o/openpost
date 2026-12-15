package handlers

import (
	"testing"

	"github.com/openpost/backend/internal/models"
)

func TestHistoryDestinationLabelIsHumanReadable(t *testing.T) {
	rendition := models.Rendition{Platform: "instagram"}
	cases := []struct {
		name    string
		account models.SocialAccount
		want    string
	}{
		{"alias wins", models.SocialAccount{Alias: " Agentura ", AccountUsername: "agentura.teapot", Slug: "instagram-agentura-teapot"}, "Agentura"},
		{"username before slug", models.SocialAccount{AccountUsername: "agentura.teapot", Slug: "instagram-agentura-teapot"}, "@agentura.teapot"},
		{"username already has an at sign", models.SocialAccount{AccountUsername: "@agentura.teapot", Slug: "instagram-agentura-teapot"}, "@agentura.teapot"},
		{"slug only when nothing else exists", models.SocialAccount{Slug: "instagram-agentura-teapot"}, "instagram-agentura-teapot"},
		{"platform last", models.SocialAccount{}, "instagram"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := historyDestinationLabel(tc.account, rendition); got != tc.want {
				t.Fatalf("display name = %q, want %q", got, tc.want)
			}
		})
	}
}
