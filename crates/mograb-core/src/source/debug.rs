// SPDX-License-Identifier: GPL-3.0-only
//! Read-only diagnostics for source drafts.
use super::{Diagnostic, SourceEngine, lint, load_source_str};
use crate::domain::source::SourceSpec;
use crate::errors::{MoGrabError, MoGrabResult};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{str::FromStr, time::Instant};

#[derive(Clone, Debug, Serialize)]
pub struct DraftReport {
    pub valid: bool,
    pub id: String,
    pub domains: Vec<String>,
    pub diagnostics: Vec<Diagnostic>,
}

pub fn check_draft(yaml: &str) -> MoGrabResult<DraftReport> {
    let spec = load_source_str(yaml, "书源编辑器")?;
    let report = lint(&spec);
    Ok(DraftReport {
        valid: report.is_ready(),
        id: spec.id,
        domains: spec.permissions.network,
        diagnostics: report.diagnostics,
    })
}

pub fn validated_draft(yaml: &str) -> MoGrabResult<SourceSpec> {
    let spec = load_source_str(yaml, "书源编辑器")?;
    let report = lint(&spec);
    if !report.is_ready() {
        return Err(MoGrabError::source_schema_with(
            "请先修正书源校验错误",
            json!({"errors": report.errors()}),
        ));
    }
    Ok(spec)
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DebugStage {
    Search,
    Book,
    Chapters,
    Content,
}

impl FromStr for DebugStage {
    type Err = MoGrabError;

    fn from_str(stage: &str) -> Result<Self, Self::Err> {
        match stage {
            "search" => Ok(Self::Search),
            "book" => Ok(Self::Book),
            "chapters" => Ok(Self::Chapters),
            "content" => Ok(Self::Content),
            _ => Err(MoGrabError::task_parameter(
                "调试阶段必须是 search、book、chapters 或 content",
            )),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct DebugResult {
    pub elapsed_ms: u64,
    pub total: usize,
    pub shown: usize,
    pub rows: Vec<Value>,
    pub content: Option<String>,
}

pub async fn run_debug(
    engine: &SourceEngine,
    spec: &SourceSpec,
    stage: DebugStage,
    input: &str,
    chapter_index: Option<i64>,
) -> MoGrabResult<DebugResult> {
    let input = input.trim();
    if input.is_empty() {
        return Err(MoGrabError::task_parameter("请输入关键词或链接"));
    }
    if !matches!(stage, DebugStage::Search) {
        let url =
            url::Url::parse(input).map_err(|_| MoGrabError::task_parameter("调试链接无效"))?;
        if !matches!(url.scheme(), "http" | "https")
            || url.host_str().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err(MoGrabError::task_parameter(
                "请输入无凭据的 HTTP 或 HTTPS 链接",
            ));
        }
    }

    let engine = engine.without_cache();
    let start = Instant::now();
    let (total, rows, content) = match stage {
        DebugStage::Search => {
            let hits = engine.search(spec, input, 1).await?;
            (
                hits.len(),
                hits.into_iter()
                    .take(50)
                    .map(|hit| {
                        json!({"title":hit.title,"author":hit.author,"url":hit.url,
                      "intro":hit.intro,"cover_url":hit.cover_url,"extra":hit.extra})
                    })
                    .collect(),
                None,
            )
        }
        DebugStage::Book => {
            let book = engine.fetch_book(spec, input).await?;
            (
                1,
                vec![
                    json!({"title":book.title,"author":book.author,"url":book.url,
                "id":book.source_book_id,"intro":book.intro,"cover_url":book.cover_url,
                "latest_chapter":book.latest_chapter,"status":book.status.as_str(),"extra":book.extra}),
                ],
                None,
            )
        }
        DebugStage::Chapters => {
            let chapters = engine.fetch_chapters(spec, input).await?;
            (
                chapters.len(),
                chapters
                    .into_iter()
                    .take(50)
                    .map(|chapter| {
                        json!({"title":chapter.title,"url":chapter.url,"index":chapter.index,
                       "source_chapter_id":chapter.source_chapter_id})
                    })
                    .collect(),
                None,
            )
        }
        DebugStage::Content => {
            let raw = engine.fetch_content(spec, input, chapter_index).await?;
            let total = raw.chars().count();
            (
                total,
                Vec::new(),
                Some(raw.chars().take(12_000).collect::<String>()),
            )
        }
    };
    let shown = content
        .as_ref()
        .map_or(rows.len(), |text| text.chars().count());
    Ok(DebugResult {
        elapsed_ms: start.elapsed().as_millis() as u64,
        total,
        shown,
        rows,
        content,
    })
}
