import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;

import 'package:material_ui/material_ui.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart'
    show
        AndroidWebViewController,
        AndroidWebViewWidget,
        AndroidWebViewWidgetCreationParams;

import '../theme/app_colors.dart';
import '../utils/car3d_asset_server.dart';

/// 车辆 3D 预览组件（仅 Android / iOS 原生实现）。
///
/// 通过 WebView 加载本地回环服务上的 `assets/car3d/index.html`（three.js + GLB），
/// 支持外观与内饰视角切换、旋转/缩放/平移、点击部件高亮、换色，以及车门、车窗、
/// 大灯与座舱灯控制。WebView 内通过 `Car3DBridge` 通道上报 `ready` / `error`；
/// 加载失败或超时时回退为静态车辆图。桌面端与 Widget 测试环境同样回退。
class CarViewer3D extends StatelessWidget {
  const CarViewer3D({super.key, this.height = 300, this.modelName = ''});

  /// 预览区域高度。
  final double height;

  /// 当前展示的车型名称（显示在预览页左上角角标中）。
  final String modelName;

  bool get _supportsNativeViewer => Platform.isAndroid || Platform.isIOS;

  @override
  Widget build(BuildContext context) {
    if (!_supportsNativeViewer) {
      return _StaticCarPreview(height: height);
    }
    return _WebViewCarViewer(height: height, modelName: modelName);
  }
}

class _WebViewCarViewer extends StatefulWidget {
  const _WebViewCarViewer({required this.height, required this.modelName});

  final double height;
  final String modelName;

  @override
  State<_WebViewCarViewer> createState() => _WebViewCarViewerState();
}

class _WebViewCarViewerState extends State<_WebViewCarViewer> {
  static const String _messageSource = 'piaobuddy-car3d';
  static int _nextViewId = 0;

  late final String _viewId;
  Widget? _platformWidget;
  Timer? _timeoutTimer;
  bool _ready = false;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _viewId = 'native-${_nextViewId++}';
    _timeoutTimer = Timer(const Duration(seconds: 15), () {
      if (!_ready && mounted) {
        setState(() => _failed = true);
      }
    });
    _initialize();
  }

  @override
  void dispose() {
    _timeoutTimer?.cancel();
    super.dispose();
  }

  Future<void> _initialize() async {
    try {
      final port = await Car3DAssetServer.instance.ensureStarted();
      if (!mounted) return;

      final controller = WebViewController();
      await controller.setJavaScriptMode(JavaScriptMode.unrestricted);
      await controller.setBackgroundColor(const Color(0x00000000));
      await controller.addJavaScriptChannel(
        'Car3DBridge',
        onMessageReceived: _onBridgeMessage,
      );
      await controller.setNavigationDelegate(
        NavigationDelegate(
          onWebResourceError: (error) {
            if (error.isForMainFrame ?? false) {
              _markFailed();
            }
          },
        ),
      );

      final platformWidget = _buildPlatformWidget(controller);
      if (!mounted) return;
      setState(() => _platformWidget = platformWidget);
      final model = Uri.encodeQueryComponent(widget.modelName);
      await controller.loadRequest(
        Uri.parse('http://127.0.0.1:$port/index.html?viewId=$_viewId&model=$model'),
      );
    } catch (_) {
      _markFailed();
    }
  }

  /// Android 端显式使用混合组合（Hybrid Composition）渲染 WebView，
  /// 避免 SurfaceTexture 模式下 WebGL 画面无法显示。
  Widget _buildPlatformWidget(WebViewController controller) {
    final platform = controller.platform;
    if (platform is AndroidWebViewController) {
      final params = AndroidWebViewWidgetCreationParams(
        controller: platform,
        layoutDirection: Directionality.of(context),
        displayWithHybridComposition: true,
      );
      return WebViewWidget.fromPlatform(platform: AndroidWebViewWidget(params));
    }
    return WebViewWidget(controller: controller);
  }

  void _onBridgeMessage(JavaScriptMessage message) {
    final raw = message.message;
    if (!raw.startsWith('{')) return;
    final Object? decoded;
    try {
      decoded = jsonDecode(raw);
    } on FormatException {
      return;
    }
    if (decoded is! Map<String, dynamic>) return;
    if (decoded['source'] != _messageSource) return;
    if ('${decoded['viewId'] ?? ''}' != _viewId) return;

    final type = decoded['type'];
    if (type == 'ready') {
      _timeoutTimer?.cancel();
      if (mounted && !_ready) {
        setState(() => _ready = true);
      }
    } else if (type == 'error') {
      _markFailed();
    }
  }

  void _markFailed() {
    if (!mounted || _failed) return;
    _timeoutTimer?.cancel();
    setState(() => _failed = true);
  }

  @override
  Widget build(BuildContext context) {
    if (_failed) {
      return _StaticCarPreview(height: widget.height);
    }
    final platformWidget = _platformWidget;
    return SizedBox(
      height: widget.height,
      width: double.infinity,
      child: Stack(
        fit: StackFit.expand,
        children: [
          if (!_ready) const _ViewerLoadingPlaceholder(),
          ?platformWidget,
        ],
      ),
    );
  }
}

/// 首屏 / WebView 创建前的加载占位，视觉与 3D 预览卡片保持一致。
class _ViewerLoadingPlaceholder extends StatelessWidget {
  const _ViewerLoadingPlaceholder();

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(22),
        gradient: const RadialGradient(
          center: Alignment(0, -0.4),
          radius: 1.25,
          colors: <Color>[Color(0xFFFFFFFF), Color(0xFFF1F5ED), Color(0xFFE5ECDF)],
          stops: <double>[0.0, 0.55, 1.0],
        ),
        border: Border.all(color: const Color(0x0F18211D)),
      ),
      child: const Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            SizedBox(
              width: 26,
              height: 26,
              child: CircularProgressIndicator(
                strokeWidth: 3,
                valueColor: AlwaysStoppedAnimation<Color>(AppColors.accentGreen),
                backgroundColor: AppColors.divider,
              ),
            ),
            SizedBox(height: 10),
            Text(
              '正在加载 3D 模型…',
              style: TextStyle(fontSize: 11, color: AppColors.textSecondary),
            ),
          ],
        ),
      ),
    );
  }
}

class _StaticCarPreview extends StatelessWidget {
  const _StaticCarPreview({required this.height});

  final double height;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: height,
      width: double.infinity,
      child: Image.asset(
        'assets/images/car.png',
        fit: BoxFit.contain,
        alignment: Alignment.center,
      ),
    );
  }
}
