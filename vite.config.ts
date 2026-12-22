import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // Set SITE_URL (e.g. https://milkyway.example.com) in .env.production to get a
  // canonical link and a preview image when the page is shared. Both need a full address.
  const site = loadEnv(mode, process.cwd(), "SITE_").SITE_URL?.replace(/\/$/, "");
  return {
    build: {
      target: "es2022",
      // The CSS minifier folds `font-stretch: 80%` into the `font` shorthand, which browsers reject.
      cssMinify: false,
    },
    plugins: [
      {
        name: "site-url",
        transformIndexHtml: () =>
          site
            ? [
                { tag: "link", attrs: { rel: "canonical", href: `${site}/` } },
                { tag: "meta", attrs: { property: "og:url", content: `${site}/` } },
                { tag: "meta", attrs: { property: "og:image", content: `${site}/preview.jpg` } },
              ]
            : [],
      },
    ],
  };
});
