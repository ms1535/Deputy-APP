use std::{env, fs, path::PathBuf};

// The app the deputy uses lives at the repo root as a single HTML file, and AGENTS.md is
// explicit that it stays that way: no bundler, no npm, no build step for the app itself.
// So the wrapper does not own a frontend -- it copies the real files into dist/ on the way
// past. Nothing here edits them, and post_monitor.html still opens by double-clicking it.
//
// Staging happens in build.rs rather than a `beforeBuildCommand` so there is no Node
// dependency and no argument about which directory a command runs from: CARGO_MANIFEST_DIR
// is always this file's folder.
const STAGED: [&str; 2] = ["post_monitor.html", "post_monitor_guide.html"];

fn main() {
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let repo_root = manifest.parent().expect("src-tauri has a parent").to_path_buf();
    let dist = manifest.join("dist");

    fs::create_dir_all(&dist).expect("create src-tauri/dist");

    for name in STAGED {
        let from = repo_root.join(name);
        // Re-run when the deputy's app changes, so a rebuild never ships a stale copy.
        println!("cargo:rerun-if-changed={}", from.display());

        if !from.exists() {
            // Failing loudly here beats shipping a window with nothing in it.
            panic!(
                "{} is missing from the repo root ({}). The wrapper has nothing to show without it.",
                name,
                repo_root.display()
            );
        }
        fs::copy(&from, dist.join(name))
            .unwrap_or_else(|e| panic!("copy {} into dist: {e}", name));
    }

    println!("cargo:rerun-if-changed=src/shim.js");
    tauri_build::build()
}
