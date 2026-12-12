// SPDX-License-Identifier: GPL-3.0-only
use crate::common::{CliExit, EXIT_ERROR, emit_json, fail_err, fail_msg, open_app};
use clap::{Args, Subcommand};
use mograb_core::content::rules::Rules;
use serde_json::Map;
use std::{fs, path::PathBuf};

#[derive(Debug, Args)]
pub struct CleanArgs {
    #[command(subcommand)]
    action: Action,
}
#[derive(Debug, Subcommand)]
enum Action {
    /// 输出当前 JSON 清洗规则
    Show,
    /// 校验并保存 JSON 规则，作用于阅读和导出
    Set { file: PathBuf },
    /// 保留规则并暂停清洗
    Disable,
    /// 预览本地 UTF-8 文本，不修改原文件
    Preview {
        file: PathBuf,
        #[arg(long)]
        rules: Option<PathBuf>,
    },
}

fn read(path: PathBuf) -> Result<String, CliExit> {
    fs::read_to_string(path)
        .map_err(|e| fail_msg("READ_ERROR", &e.to_string(), Map::new(), EXIT_ERROR, false))
}
fn parse(path: PathBuf) -> Result<Rules, CliExit> {
    serde_json::from_str(&read(path)?)
        .map_err(|e| fail_msg("RULES_ERROR", &e.to_string(), Map::new(), EXIT_ERROR, false))
}

pub async fn run(args: CleanArgs, verbose: bool) -> Result<(), CliExit> {
    let app = open_app(verbose, false).await?;
    let repo = app.preferences.as_ref();
    let result = async {
        let mut rules = Rules::load(repo).await.map_err(|e| fail_err(&e, false))?;
        match args.action {
            Action::Show => emit_json(&rules),
            Action::Preview {
                file,
                rules: custom,
            } => {
                if let Some(path) = custom {
                    rules = parse(path)?;
                }
                let input = read(file)?;
                let output = rules
                    .compile()
                    .and_then(|f| f.apply(&input))
                    .map_err(|e| fail_err(&e, false))?;
                print!("{output}");
            }
            action => {
                if let Action::Set { file } = action {
                    rules = parse(file)?;
                } else {
                    rules.enabled = false;
                }
                rules.save(repo).await.map_err(|e| fail_err(&e, false))?;
                emit_json(&rules);
            }
        }
        Ok(())
    }
    .await;
    app.aclose().await;
    result
}
