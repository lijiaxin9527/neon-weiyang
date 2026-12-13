# Steam 上传

1. 在 GitHub Actions 跑 `build-windows`，下载 `neon-weiyang-win64` 产物。
2. 把解压后的目录内容放进 `shell/steam/content/`。
3. 从 Steam 下载 `steam_api64.dll`，放到 exe 同目录。
4. 把 `app_build.vdf` / `depot_build_windows.vdf` 里的 AppID、DepotID 换成真实值。
5. 执行：

```bash
steamcmd +login <账号> \
  +run_app_build ../steam/app_build.vdf \
  +quit
```

注意：
- `steam_appid.txt` 只用于开发期（AppID 480），正式发布时由 Steam 客户端注入，不要打进 depot。
- 存档在 `%APPDATA%/霓虹未央/save.json`，Steamworks 后台把这个目录设为 Cloud 同步路径。
