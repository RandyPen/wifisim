# 在 Vercel 部署 WiFiSim

[English instructions](#deploy-wifisim-on-vercel)

## 1. 本地检查

在包含 `package.json` 与 `vercel.json` 的目录（本项目中的 `site`）运行：

```sh
bun test
bun run dev
```

打开终端显示的本地地址。打开 `/` 后可用右上角按钮切换语言。参数 `/?lang=en` 直接打开英文界面，切换会保留当前仿真。

## 2. 连接 Vercel

**从 GitHub 导入。** 在 [Vercel 新建项目](https://vercel.com/new) 页面连接拥有该仓库的 GitHub 账号，并授权 Vercel GitHub App 访问 `wifisim`。选择 **Import**，框架使用 **Other**。本项目的 Git 仓库根目录已包含 `package.json` 和 `vercel.json`，保留 **Root Directory** 为 `.`。保留构建和输出目录的默认设置，`vercel.json` 会执行 `bun run build` 并发布 `dist/client`。环境变量留空，点击 **Deploy**。在 **Settings → Environments → Production** 确认生产分支为 `main`，之后推送到 `main` 会触发生产部署。

**从本机命令行部署。** 进入同一个目录，用自己的 Vercel 账号创建预览。检查预览后再发布生产版。

```sh
bunx vercel@latest login
bunx vercel@latest deploy
bunx vercel@latest deploy --prod
```

首次链接时，选择你的个人或团队空间和项目。本项目不需要数据库、GPU 或环境变量。照片建模和采购建议使用访问者在页面上输入的 Kimi API Key；覆盖仿真和透射实验直接在浏览器运行。

## 3. 检查预览

1. 打开 `/`，调整设备位置后切换语言，确认楼层选择和设备摆位保留。
2. 打开平板透射实验，确认可重算。若 WASM 加载失败，请确认 `/slab-fdtd.wasm` 返回 `application/wasm`。
3. 打开照片建模，用自己的 Kimi Key 和对应账号地区试一张照片。照片在上传前压缩，应用把请求限制在 4 MB 内，以适配 Vercel Functions 的标准 4.5 MB 上限。
4. 若 Kimi 任务遇到平台超时，检查项目的 **Fluid Compute** 和函数时长设置。项目为两个 Kimi 函数配置了 100 秒，应用请求超时为 90 秒。

[Vercel 构建设置](https://vercel.com/docs/builds/configure-a-build) · [Bun Functions](https://vercel.com/docs/functions/runtimes/bun) · [函数限制](https://vercel.com/docs/functions/limitations)

# Deploy WiFiSim on Vercel

## 1. Run it locally

Run these commands in the directory containing `package.json` and `vercel.json`, which is `site` in this workspace:

```sh
bun test
bun run dev
```

Open the local URL printed in your terminal. Switch languages on the same page, or open `/?lang=en` for English.

## 2. Deploy a preview

**GitHub import.** Open [Vercel New Project](https://vercel.com/new), connect the GitHub account that owns the repository, and grant the Vercel GitHub App access to `wifisim`. Select **Import** and choose **Other** as the framework. Keep **Root Directory** as `.` because `package.json` and `vercel.json` are at the repository root. Leave the build and output settings at their defaults. `vercel.json` runs `bun run build` and publishes `dist/client`. Leave the environment variables empty and click **Deploy**. Confirm that `main` is the production branch under **Settings → Environments → Production** so that pushes to `main` trigger production deployments.

**Vercel CLI.** From the same directory, sign in and create a preview. Use the last command only after reviewing the preview.

```sh
bunx vercel@latest login
bunx vercel@latest deploy
bunx vercel@latest deploy --prod
```

Choose your own account scope and project when prompted. The project requires no database, GPU, or environment variables. Visitors enter their own Kimi API key for photo modeling and purchasing advice. Coverage and the slab experiment run in the browser.

## 3. Verify the preview

1. Visit `/`, move a device, and switch languages. Verify that the selected floor and device placements are preserved.
2. Open the slab experiment and change a parameter. If it fails to load, check that `/slab-fdtd.wasm` is served as `application/wasm`.
3. Test one photo using your Kimi API key and its account region. Images are compressed before upload and the app caps requests at 4 MB, below Vercel Functions’ standard 4.5 MB limit.
4. If a Kimi function times out, check **Fluid Compute** and your plan’s function duration. The project configures a 100-second function duration with a 90-second application timeout.

[Build settings](https://vercel.com/docs/builds/configure-a-build) · [Bun Functions](https://vercel.com/docs/functions/runtimes/bun) · [Function limits](https://vercel.com/docs/functions/limitations)
