package site

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/urbit/udi.urbit.org/internal/metrics"
)

func TestBuildRendersDraftAndCopiesAssets(t *testing.T) {
	root := t.TempDir()
	write(t, filepath.Join(root, "site", "index.html.tmpl"), `<p>{{formatCount .Snapshot.Metrics.ActiveRepositories}}</p><p>{{.Freshness}}</p>{{if .IsDraft}}<p>draft</p>{{end}}`)
	write(t, filepath.Join(root, "site", "methodology.html.tmpl"), `<p>Methodology {{.Snapshot.MethodologyVersion}}</p>`)
	write(t, filepath.Join(root, "site", "donate.html.tmpl"), `<p>Donate {{.FooterStatus}}</p>`)
	write(t, filepath.Join(root, "site", "reports.html.tmpl"), `<p>Reports {{.FooterStatus}}</p>`)
	write(t, filepath.Join(root, "site", "contribute.html.tmpl"), `<p>Contribute {{.FooterStatus}}</p>`)
	write(t, filepath.Join(root, "site", "contribute", "verepool.html.tmpl"), `<p>Verepool {{.FooterStatus}}</p>`)
	write(t, filepath.Join(root, "site", "styles.css"), `body{color:#3f3f3f}`)
	output := filepath.Join(root, "dist")
	if err := Build(root, output, metrics.DraftSnapshot()); err != nil {
		t.Fatalf("Build() error = %v", err)
	}
	page, err := os.ReadFile(filepath.Join(output, "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"<p>—</p>", "Awaiting first data refresh", "<p>draft</p>"} {
		if !strings.Contains(string(page), want) {
			t.Errorf("index.html missing %q: %s", want, page)
		}
	}
	if _, err := os.Stat(filepath.Join(output, "styles.css")); err != nil {
		t.Fatalf("copied styles: %v", err)
	}
	if _, err := os.Stat(filepath.Join(output, "data", "latest.json")); err != nil {
		t.Fatalf("copied data: %v", err)
	}
	methodology, err := os.ReadFile(filepath.Join(output, "methodology", "index.html"))
	if err != nil {
		t.Fatalf("rendered methodology: %v", err)
	}
	if !strings.Contains(string(methodology), "Methodology 2026-08-12.1") {
		t.Errorf("methodology page missing snapshot version: %s", methodology)
	}
	donate, err := os.ReadFile(filepath.Join(output, "donate", "index.html"))
	if err != nil {
		t.Fatalf("rendered donate page: %v", err)
	}
	if !strings.Contains(string(donate), "Donate Data draft") {
		t.Errorf("donate page missing footer status: %s", donate)
	}
}

func TestBuildRejectsInvalidSnapshotWithoutReplacingOutput(t *testing.T) {
	root := t.TempDir()
	output := filepath.Join(root, "dist")
	write(t, filepath.Join(output, "sentinel.txt"), "keep")
	snapshot := metrics.DraftSnapshot()
	snapshot.SchemaVersion = 99
	if err := Build(root, output, snapshot); err == nil {
		t.Fatal("Build() error = nil, want validation error")
	}
	if data, err := os.ReadFile(filepath.Join(output, "sentinel.txt")); err != nil || string(data) != "keep" {
		t.Fatalf("existing output changed: data=%q err=%v", data, err)
	}
}

func TestProductionTemplatesRenderSiteRoutes(t *testing.T) {
	root := filepath.Join("..", "..")
	output := filepath.Join(t.TempDir(), "dist")
	if err := Build(root, output, metrics.DraftSnapshot()); err != nil {
		t.Fatalf("Build() production template: %v", err)
	}
	for page, markers := range map[string][]string{
		"index.html": {
			`id="site-title" aria-label="Urbit Development Institute"`, "Explore the Urbit software stack",
			`href="#mission"`, `href="#initiatives"`, `href="#support"`, `href="#community-stats"`,
			`href="/contribute/#ecosystem-projects"`, "Explore public repositories",
			`for="apps">03 Apps`, `for="arvo">02 Arvo`, `for="vere">01 Vere`,
			`>03 APPS</text>`, `>02 ARVO</text>`, `>01 VERE</text>`,
			`id="community-stats"`, `href="/methodology/"`, `href="https://network.urbit.org"`,
			"Urbit OS hardening.", "submitted a full proposal", "Funding has not been awarded.",
			`href="/reports/"`, `href="/contribute/"`,
		},
		"methodology/index.html": {"How the numbers are counted.", "All-time contributor", "Methodology v2026-08-12.1"},
		"donate/index.html": {
			`href="#financial">Financial</a>`, `id="crypto"`, `id="special-gifts"`,
			`href="mailto:kenny@urbit.org?subject=`,
			`<script async src="https://js.stripe.com/v3/buy-button.js"></script>`,
			"<stripe-buy-button", `href="/tax-planner/"`, "subject to applicable limits",
		},
		"reports/index.html": {
			"Azimuth security audit", "Urbit+Security+Audit+-+June+17th.pdf",
			"New reports will be added", `href="https://ustj.urbit.org"`,
		},
		"contribute/index.html": {
			`href="/contribute/verepool/"`, `id="how-to"`, `id="ai-inference"`, `id="community-projects"`,
			`href="mailto:kenny@urbit.org?subject=`,
		},
		"contribute/verepool/index.html": {
			`href="/contribute/"`, `href="./join.txt"`, `href="/agent-api.md"`,
			`id="pool"`, `id="connect"`, `type="module" src="./pool.mjs"`,
		},
		"tax-planner/index.html": {`href="#financial">Donate</a>`, "<stripe-buy-button", `id="donationLink"`},
	} {
		contents, err := os.ReadFile(filepath.Join(output, page))
		if err != nil {
			t.Fatal(err)
		}
		for _, want := range append(markers,
			`srcset="/assets/udi.svg"`,
			`src="/assets/udi-lockup.svg" alt="Urbit Development Institute"`,
			`href="/favicon.svg"`,
			`class="donate-button" href="/donate/#financial"`,
			`src="/sections.js"`,
		) {
			if !strings.Contains(string(contents), want) {
				t.Errorf("%s missing site content %q", page, want)
			}
		}
		_, menu, found := strings.Cut(string(contents), `<details class="section-menu">`)
		menu, _, closed := strings.Cut(menu, "</details>")
		if !found || !closed || !strings.Contains(menu, `href="#top"`) {
			t.Errorf("%s missing section navigation", page)
		}
		for _, link := range strings.Split(menu, `href="#`)[1:] {
			id, _, _ := strings.Cut(link, `"`)
			if strings.Count(string(contents), `id="`+id+`"`) != 1 {
				t.Errorf("%s needs one destination for section link #%s", page, id)
			}
		}
		if page == "donate/index.html" || page == "tax-planner/index.html" {
			if !strings.Contains(menu, `href="#financial"`) ||
				!strings.Contains(string(contents), `id="stripe" class="anchor-alias"`) {
				t.Errorf("%s should link to financial donations and retain the previous anchor", page)
			}
		}
		if page == "index.html" || page == "contribute/index.html" {
			if !strings.Contains(menu, `href="#ecosystem-projects">Ecosystem projects</a>`) ||
				!strings.Contains(string(contents), `id="community-projects" class="anchor-alias"`) {
				t.Errorf("%s should link to ecosystem projects and retain the previous anchor", page)
			}
		}
		if page == "index.html" {
			for id, count := range map[string]int{"about": 3, "initiatives": 5} {
				_, section, _ := strings.Cut(string(contents), `id="`+id+`"`)
				section, _, _ = strings.Cut(section, "</section>")
				if !strings.Contains(section, `class="disclosure-list"`) || strings.Count(section, "<details>") != count {
					t.Errorf("%s should have %d collapsible topics", id, count)
				}
			}
		}
		for _, unwanted := range []string{"active contributor", "/support/", "#stripe"} {
			if strings.Contains(strings.ToLower(string(contents)), unwanted) {
				t.Errorf("%s still contains %q", page, unwanted)
			}
		}
	}
	for _, name := range []string{"index.html", "planner.css", "model.mjs", "planner.mjs"} {
		source, err := os.ReadFile(filepath.Join(root, "site", "tax-planner", name))
		if err != nil {
			t.Fatal(err)
		}
		built, err := os.ReadFile(filepath.Join(output, "tax-planner", name))
		if err != nil {
			t.Fatal(err)
		}
		if string(source) != string(built) {
			t.Errorf("calculator asset %s differs from source", name)
		}
	}
}

func write(t *testing.T, path, data string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(data), 0o644); err != nil {
		t.Fatal(err)
	}
}
