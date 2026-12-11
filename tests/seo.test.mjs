import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";
import robots from "../app/robots.js";
import sitemap from "../app/sitemap.js";
import { createMomentJsonLd, createMomentMetadata, momentPath, moments } from "../app/content/moments.mjs";
import {
  createEntryJsonLd,
  createEntryMetadata,
  createHomeJsonLd,
  createHomeMetadata,
  entries,
  homeCopy,
  SITE_URL,
} from "../app/content/registry.mjs";

const pageMetadata = ["en", "cn"].flatMap((language) => [
  createHomeMetadata(language),
  ...entries.map((entry) => createEntryMetadata(entry, language)),
  ...moments.map((collection) => createMomentMetadata(collection, language)),
]);

test("canonical, sitemap, robots and reciprocal language links agree on the final host", () => {
  assert.equal(SITE_URL, "https://www.zhemin.ltd");
  assert.deepEqual(robots().rules, { userAgent: "*", allow: "/" });
  assert.equal(robots().sitemap, `${SITE_URL}/sitemap.xml`);
  const pages = sitemap();
  const byUrl = new Map(pages.map((page) => [page.url, page]));
  assert.equal(byUrl.size, pageMetadata.length);

  for (const metadata of pageMetadata) {
    const canonical = new URL(metadata.alternates.canonical, SITE_URL).href;
    const page = byUrl.get(canonical);
    assert.ok(page, `${canonical} is missing from the sitemap`);
    assert.equal(new URL(metadata.openGraph.url, SITE_URL).href, canonical);
    assert.equal(metadata.alternates.languages["x-default"], metadata.alternates.languages.en);
    assert.equal(Object.hasOwn(page, "lastModified"), false);
    for (const [language, path] of Object.entries(metadata.alternates.languages)) {
      const url = new URL(path, SITE_URL);
      assert.equal(url.origin, SITE_URL);
      assert.equal(page.alternates.languages[language], url.href);
      assert.deepEqual(byUrl.get(url.href)?.alternates, page.alternates);
    }
  }
});

test("share images exist with accurate dimensions and translated descriptions", async () => {
  const dimensions = new Map();
  for (const metadata of pageMetadata) {
    assert.deepEqual(metadata.twitter.images, metadata.openGraph.images);
    assert.equal(metadata.openGraph.images.length, 1);
    const image = metadata.openGraph.images[0];
    const url = new URL(image.url);
    assert.equal(url.origin, SITE_URL);
    assert.ok(image.alt.trim());
    const path = url.pathname === "/icon.png" ? "app/icon.png" : `public${url.pathname}`;
    if (!dimensions.has(path)) dimensions.set(path, await sharp(path).metadata());
    assert.equal(image.width, dimensions.get(path).width, path);
    assert.equal(image.height, dimensions.get(path).height, path);
  }

  const portrait = dimensions.get("public/zhemin-profile.webp");
  assert.equal(portrait.width * 5, portrait.height * 4, "homepage portrait must preserve 4:5 aspect ratio");
  assert.equal(portrait.exif, undefined, "homepage portrait must not expose EXIF metadata");

  for (const collection of moments) {
    for (const language of ["cn", "en"]) {
      const image = createMomentMetadata(collection, language).openGraph.images[0];
      assert.equal(new URL(image.url).pathname, collection.photos[0].thumb);
      assert.equal(image.alt, collection.photos[0].alt[language]);
    }
  }
});

test("article metadata does not infer authors or dates, or describe the icon as article content", async () => {
  const originalEntries = JSON.stringify(entries);
  for (const entry of entries) {
    for (const language of ["cn", "en"]) {
      const metadata = createEntryMetadata(entry, language);
      const jsonLd = createEntryJsonLd(entry, language);
      assert.equal(jsonLd["@type"], "Article");
      assert.equal(jsonLd.headline, entry.title[language]);
      assert.equal(jsonLd.mainEntityOfPage, new URL(metadata.alternates.canonical, SITE_URL).href);
      assert.equal(jsonLd.isPartOf["@id"], `${SITE_URL}/#website`);
      for (const value of [metadata, metadata.openGraph, jsonLd]) {
        for (const key of ["author", "authors", "creator", "datePublished", "dateModified", "publishedTime", "modifiedTime"]) {
          assert.equal(Object.hasOwn(value, key), false, `${entry.slug}: unexpected ${key}`);
        }
      }

      const content = await readFile(`app/${entry.section}/${entry.slug}/content.${language}.mdx`, "utf8");
      const firstImage = content.match(/!\[([^\]]*)\]\((\/[^\s)\"]+)/);
      const shareImage = metadata.openGraph.images[0];
      if (firstImage) {
        assert.equal(new URL(shareImage.url).pathname, firstImage[2]);
        assert.equal(shareImage.alt, firstImage[1]);
        assert.equal(jsonLd.image, shareImage.url);
      } else {
        assert.equal(new URL(shareImage.url).pathname, "/icon.png");
        assert.equal(Object.hasOwn(jsonLd, "image"), false);
      }
    }
  }
  assert.equal(JSON.stringify(entries), originalEntries, "metadata generation must not mutate content records");
});

test("both homepages connect the brand to the same person and their visible translated biography", () => {
  const people = [];
  const titles = {
    cn: "Zhemin Lin｜基本面研究、文章与项目",
    en: "Zhemin Lin | Fundamental Research, Writing & Projects",
  };
  for (const language of ["cn", "en"]) {
    const metadata = createHomeMetadata(language);
    const graph = createHomeJsonLd(language)["@graph"];
    const canonical = new URL(metadata.alternates.canonical, SITE_URL).href;
    assert.equal(graph.length, 3);
    const website = graph.find((node) => node["@type"] === "WebSite");
    const profile = graph.find((node) => node["@type"] === "ProfilePage");
    const person = graph.find((node) => node["@type"] === "Person");
    assert.deepEqual(profile, {
      "@type": "ProfilePage",
      "@id": `${canonical}#profile`,
      url: canonical,
      name: homeCopy[language].title,
      inLanguage: language === "cn" ? "zh-CN" : "en",
      isPartOf: { "@id": website["@id"] },
      mainEntity: { "@id": person["@id"] },
    });
    assert.equal(website.url, `${SITE_URL}/`);
    assert.equal(website.name, "Zhemin");
    assert.equal(website.alternateName, "Zhemin Lin");
    assert.equal(person.url, `${SITE_URL}/`);
    assert.equal(person.name, "Zhemin Lin");
    assert.equal(person.alternateName, "Zhemin");
    assert.equal(person.description, homeCopy[language].intro[3]);
    assert.equal(metadata.title, "Zhemin Lin");
    assert.equal(metadata.openGraph.title, titles[language]);
    assert.equal(metadata.twitter.title, titles[language]);
    for (const description of [website.description, metadata.description, metadata.openGraph.description, metadata.twitter.description]) {
      assert.equal(description, homeCopy[language].description);
    }
    assert.equal(website.about["@id"], person["@id"]);
    assert.deepEqual(person.sameAs, [
      "https://x.com/zheminlin",
      "https://github.com/zheminlin266",
      "https://www.linkedin.com/in/zhemin-lin-47b721169",
      "https://www.xiaohongshu.com/user/profile/5c15276d0000000006036713",
    ]);
    assert.ok(graph.every((node) => !Object.hasOwn(node, "author")));
    const { description, ...identity } = person;
    people.push(identity);
  }
  assert.deepEqual(people[0], people[1]);
});

test("homepage footer social links retain their destinations and identify the same person", async () => {
  const source = await readFile(new URL("../app/components/home-page.js", import.meta.url), "utf8");
  const socialNav = source.match(/<nav\b[^>]*className="footer-social"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(socialNav, "missing footer social links");
  const links = Array.from(socialNav.matchAll(/<a\s+[^>]+>/g), ([tag]) =>
    ["href", "target", "rel"].map((attribute) => tag.match(new RegExp(`\\s${attribute}="([^"]*)"`))?.[1]),
  );
  assert.deepEqual(links, [
    ["https://www.xiaohongshu.com/user/profile/5c15276d0000000006036713", "_blank", "noopener noreferrer me"],
    ["https://x.com/zheminlin", "_blank", "noreferrer me"],
    ["https://github.com/zheminlin266", "_blank", "noreferrer me"],
  ]);
});

test("gallery structured data describes only the displayed photos in their displayed order and language", () => {
  const originalCollections = JSON.stringify(moments);
  const identifiers = new Set();
  for (const collection of moments) {
    for (const language of ["en", "cn"]) {
      const gallery = createMomentJsonLd(collection, language);
      const canonical = new URL(momentPath(collection.slug, language), SITE_URL).href;
      assert.equal(gallery["@type"], "ImageGallery");
      assert.equal(gallery.url, canonical);
      assert.equal(gallery.name, collection.label[language]);
      assert.equal(gallery.inLanguage, language === "cn" ? "zh-CN" : "en");
      assert.equal(gallery.isPartOf["@id"], `${SITE_URL}/#website`);
      assert.equal(gallery.hasPart.length, collection.photos.length);
      for (const [index, image] of gallery.hasPart.entries()) {
        const photo = collection.photos[index];
        const id = new URL(image["@id"]);
        assert.equal(id.origin + id.pathname, canonical);
        assert.equal(decodeURIComponent(id.hash.slice(1)), photo.id);
        assert.equal(identifiers.has(image["@id"]), false);
        identifiers.add(image["@id"]);
        assert.equal(image["@type"], "ImageObject");
        assert.equal(image.name, photo.alt[language]);
        assert.equal(image.contentUrl, new URL(photo.src, SITE_URL).href);
        assert.equal(image.thumbnailUrl, new URL(photo.thumb, SITE_URL).href);
        for (const dimension of ["width", "height"]) {
          assert.equal(image[dimension]["@type"], "QuantitativeValue");
          assert.equal(image[dimension].value, photo[dimension]);
          assert.equal(image[dimension].unitText, "px");
        }
      }
      for (const node of [gallery, ...gallery.hasPart]) {
        for (const key of ["author", "creator", "datePublished", "dateModified", "license", "copyrightHolder"]) {
          assert.equal(Object.hasOwn(node, key), false, `unexpected inferred ${key}`);
        }
      }
    }
  }
  assert.equal(JSON.stringify(moments), originalCollections);
});
