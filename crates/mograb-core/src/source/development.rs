// SPDX-License-Identifier: GPL-3.0-only
use std::path::{Path, PathBuf};

pub fn resolve_source_manifest(target: &Path) -> Result<(PathBuf, PathBuf), String> {
    if target.is_dir() {
        for name in ["source.yaml", "source.yml", "source.json"] {
            let candidate = target.join(name);
            if candidate.is_file() {
                return Ok((candidate, target.to_path_buf()));
            }
        }
        Err(format!(
            "目录 {} 下找不到 source.yaml / source.yml / source.json",
            target.display()
        ))
    } else if target.is_file() {
        let dir = target
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        Ok((target.to_path_buf(), dir))
    } else {
        Err(format!("路径不存在: {}", target.display()))
    }
}

pub fn source_template(name: &str) -> (String, &'static str, &'static str) {
    let template = format!(
        r###"spec_version: 1
id: {name}
name: {name} 示例书源
version: 0.1.0
homepage: https://example.com
capabilities: [search, book, chapters, content]

network:
  concurrency: 2
  request_interval_ms: 500

permissions:
  network:
    - example.com

search:
  request:
    method: GET
    url: "https://example.com/search"
    query:
      q: "{{{{ keyword }}}}"
  result:
    list: ".book-item"
    fields:
      title: ".title@text"
      url: "a@href"
      author: ".author@text"
  transform:
    - trim

book:
  request:
    method: GET
    url: "{{{{ book.url }}}}"
  fields:
    title: "h1.title@text"
    author: ".author@text"

chapters:
  request:
    method: GET
    url: "{{{{ book.url }}}}"
  result:
    list: "#chapters li"
    fields:
      title: "a@text"
      url: "a@href"

content:
  request:
    method: GET
    url: "{{{{ chapter.url }}}}"
  body: "#content@html"
  transform:
    - trim
    - remove_html
"###
    );
    let cases = r#"- capability: search
  url: "https://example.com/search?q=demo"
  keyword: demo
  files: [search.html]
"#;
    let sample_html = r#"<!doctype html>
<html><body>
<div class="book-item">
  <a href="/book/1"><span class="title">示例书籍</span></a>
  <span class="author">示例作者</span>
</div>
</body></html>
"#;
    (template, cases, sample_html)
}
