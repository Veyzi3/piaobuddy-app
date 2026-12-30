# piaobuddy

A new Flutter project.

## Getting Started

This project is a starting point for a Flutter application.

A few resources to get you started if this is your first Flutter project:

- [Learn Flutter](https://docs.flutter.dev/get-started/learn-flutter)
- [Write your first Flutter app](https://docs.flutter.dev/get-started/codelab)
- [Flutter learning resources](https://docs.flutter.dev/reference/learning-resources)

For help getting started with Flutter development, view the
[online documentation](https://docs.flutter.dev/), which offers tutorials,
samples, guidance on mobile development, and a full API reference.

## 3D 车辆预览

首页「我的座驾」仅作为普通展示页，点击车辆图片或「3D 看车」入口进入车辆预览页（`lib/pages/vehicle_preview_page.dart`），仅面向 Android / iOS 提供可交互 3D 车辆（`lib/widgets/car_viewer_3d_native.dart`）。

- **模型与渲染**：three.js r170 + three.js 官方示例模型 `ferrari.glb`（Draco 压缩，来源 `https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/ferrari.glb`），已下载并打包在 `assets/car3d/`，运行时不依赖外网。
- **交互能力**：单指旋转、双指缩放/平移；前侧 / 侧面 / 车尾 / 俯视 / 内饰视角切换；点击部件高亮并查看部件信息；6 种车漆实时切换；左门 / 右门开合（按几何壳体拆分车门及后视镜、门把手、门内饰件）、车窗升降、大灯与座舱灯开关；自动旋转与重置视角。
- **加载方式**：通过 `webview_flutter` 加载应用内回环 HTTP 服务（`lib/utils/car3d_asset_server.dart`，仅监听 `127.0.0.1`）提供的 `assets/car3d/index.html`，JS 通过 `Car3DBridge` 通道回传 `ready` / `error`。Android 端使用混合组合（Hybrid Composition）保证 WebGL 显示，并配置 `INTERNET` 权限与 localhost 明文白名单；iOS 端配置 `NSAllowsLocalNetworking`。
- **回退**：加载失败 / 超时或非 Android / iOS 环境（桌面端、Widget 测试）回退为静态车辆图 `assets/images/car.png`。
