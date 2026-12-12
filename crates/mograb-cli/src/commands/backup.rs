// SPDX-License-Identifier: GPL-3.0-only
use crate::common::{CliExit, EXIT_ERROR, emit_json, fail_msg};
use clap::{Args, Subcommand};
use mograb_core::{backup, config::get_paths};
use serde_json::{Map, json};
use std::path::PathBuf;

#[derive(Debug, Args)]
pub struct BackupArgs {
    #[command(subcommand)]
    pub action: Action,
    #[arg(long, global = true)]
    pub json: bool,
}

#[derive(Debug, Subcommand)]
pub enum Action {
    /// 创建单文件备份（不会覆盖已有文件）
    Create {
        #[arg(short, long)]
        output: Option<PathBuf>,
    },
    /// 在新目录恢复备份，通过 MOGRAB_HOME 使用恢复的书架
    Restore {
        file: PathBuf,
        #[arg(short, long)]
        dir: Option<PathBuf>,
    },
}

pub async fn run(args: BackupArgs) -> Result<(), CliExit> {
    let paths = get_paths(None);
    let (target, result) = match args.action {
        Action::Create { output } => {
            let target = output.unwrap_or_else(|| {
                PathBuf::from(format!(
                    "mograb-{}.mgbak",
                    chrono::Local::now().format("%Y%m%d-%H%M%S")
                ))
            });
            let result = backup::create(&paths, &target).await;
            (target, result)
        }
        Action::Restore { file, dir } => {
            let target = dir.unwrap_or_else(|| file.with_extension("restored"));
            let result = backup::restore(&file, &target).await;
            (target, result)
        }
    };
    let stats = result.map_err(|e| {
        fail_msg(
            "BACKUP_ERROR",
            &e.to_string(),
            Map::new(),
            EXIT_ERROR,
            args.json,
        )
    })?;
    if args.json {
        emit_json(&json!({"path":target,"summary":stats}));
    } else {
        println!(
            "{} · {} 本书，{} 章，{} 个书源",
            target.display(),
            stats.books,
            stats.chapters,
            stats.sources
        );
    }
    Ok(())
}
