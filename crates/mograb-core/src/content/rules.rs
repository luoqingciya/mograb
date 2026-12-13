// SPDX-License-Identifier: GPL-3.0-only
//! Non-destructive chapter filters shared by readers and exporters.
use crate::domain::chapter::Chapter;
use crate::errors::{MoGrabError, MoGrabResult};
use crate::storage::SettingsRepository;
use opencc_fmmseg::OpenCC;
use regex::RegexSet;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

const KEY: &str = "content.rules.v1";
static CONVERTER: LazyLock<OpenCC> = LazyLock::new(OpenCC::new);

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Script {
    #[default]
    Original,
    Simplified,
    Traditional,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Rules {
    pub enabled: bool,
    pub remove: Vec<String>,
    pub replace: Vec<(String, String)>,
    pub script: Script,
}

pub struct Filter {
    rules: Rules,
    remove: RegexSet,
}

impl Rules {
    pub async fn load(repo: &dyn SettingsRepository) -> MoGrabResult<Self> {
        match repo.get(KEY).await? {
            Some(raw) => serde_json::from_str(&raw).map_err(|e| MoGrabError::config(e.to_string())),
            None => Ok(Self::default()),
        }
    }

    pub async fn save(&self, repo: &dyn SettingsRepository) -> MoGrabResult<()> {
        self.compile()?;
        let text = serde_json::to_string(self).map_err(|e| MoGrabError::config(e.to_string()))?;
        repo.set(KEY, &text).await
    }

    pub fn compile(&self) -> MoGrabResult<Filter> {
        if self.replace.iter().any(|(from, _)| from.is_empty())
            || self.remove.iter().any(|s| s.trim().is_empty())
        {
            return Err(MoGrabError::config("过滤表达式和替换原文不能为空"));
        }
        let remove = RegexSet::new(&self.remove)
            .map_err(|e| MoGrabError::config(format!("过滤表达式无效：{e}")))?;
        Ok(Filter {
            rules: self.clone(),
            remove,
        })
    }
}

impl Filter {
    pub fn apply(&self, text: &str) -> MoGrabResult<String> {
        if !self.rules.enabled {
            return Ok(text.to_owned());
        }
        let mut out = if self.remove.is_empty() {
            text.to_owned()
        } else {
            text.split('\n')
                .filter(|line| !self.remove.is_match(line))
                .collect::<Vec<_>>()
                .join("\n")
        };
        let max = text.len().saturating_mul(8).max(1_048_576);
        for (from, to) in &self.rules.replace {
            if to.len() > from.len()
                && out.matches(from).count() > (max - out.len()) / (to.len() - from.len())
            {
                return Err(MoGrabError::config("替换结果过大，请检查替换规则"));
            }
            out = out.replace(from, to);
        }
        Ok(match self.rules.script {
            Script::Original => out,
            Script::Simplified => CONVERTER.t2s(&out, false),
            Script::Traditional => CONVERTER.s2t(&out, false),
        })
    }

    pub fn chapter(&self, chapter: &mut Chapter) -> MoGrabResult<()> {
        if self.rules.enabled
            && let Some(text) = &chapter.content
        {
            let out = self.apply(text)?;
            if !text.trim().is_empty() && out.trim().is_empty() {
                return Err(MoGrabError::config(format!(
                    "清洗后《{}》正文为空，请调整规则",
                    chapter.title
                )));
            }
            if &out != text {
                let count = super::count_words(&out);
                chapter.refresh_content(out);
                chapter.word_count = count as i64;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filters_convert_after_ordered_replacement() {
        let mut rules = Rules {
            enabled: true,
            remove: vec!["^广告".into()],
            replace: vec![("甲".into(), "乙".into()), ("乙".into(), "書".into())],
            script: Script::Simplified,
        };
        let input = "广告链接\n甲和閱讀";
        assert_eq!(rules.compile().unwrap().apply(input).unwrap(), "书和阅读");
        rules.script = Script::Traditional;
        assert_eq!(rules.compile().unwrap().apply("阅读").unwrap(), "閱讀");
        rules.enabled = false;
        assert_eq!(rules.compile().unwrap().apply(input).unwrap(), input);
        rules.remove.push("[".into());
        assert!(rules.compile().is_err());
    }
}
