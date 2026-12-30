import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/services.dart' show rootBundle;

/// 为 Android / iOS 的 WebView 提供 3D 预览页面的本地静态资源服务。
///
/// WebView 直接加载 `file://` 下的 ES Module / WASM / GLB 会受同源策略限制，
/// 因此这里在 `127.0.0.1` 回环地址上启动一个只读 HTTP 服务，把
/// `assets/car3d/` 下的页面、three.js 与 GLB 模型暴露给 WebView。
/// 服务仅在应用进程内监听回环地址，不对外网开放。
class Car3DAssetServer {
  Car3DAssetServer._();

  /// 全局单例：整个应用生命周期内只启动一个本地服务端口。
  static final Car3DAssetServer instance = Car3DAssetServer._();

  static const String assetPrefix = 'assets/car3d/';
  static final RegExp _allowedPath = RegExp(r'^[a-zA-Z0-9._/-]+$');

  HttpServer? _server;
  Future<int>? _starting;
  final Map<String, Uint8List> _cache = {};

  /// 确保本地服务已启动并返回监听端口。
  ///
  /// 并发调用会复用同一次启动过程；启动失败时抛出异常并允许下次重试。
  Future<int> ensureStarted() {
    final existing = _server;
    if (existing != null) {
      return Future.value(existing.port);
    }
    return _starting ??= _start();
  }

  Future<int> _start() async {
    try {
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      server.autoCompress = true;
      _server = server;
      server.listen(_handleRequest);
      return server.port;
    } finally {
      _starting = null;
    }
  }

  Future<void> _handleRequest(HttpRequest request) async {
    final response = request.response;
    try {
      if (request.method != 'GET' && request.method != 'HEAD') {
        response.statusCode = HttpStatus.methodNotAllowed;
        await response.close();
        return;
      }

      var relative = Uri.decodeComponent(request.uri.path);
      while (relative.startsWith('/')) {
        relative = relative.substring(1);
      }
      if (relative.isEmpty) {
        relative = 'index.html';
      }

      final isSafePath =
          _allowedPath.hasMatch(relative) && !relative.contains('..') && !relative.contains('\\');
      final bytes = isSafePath ? await _loadAsset(relative) : null;
      if (bytes == null) {
        response.statusCode = HttpStatus.notFound;
        await response.close();
        return;
      }

      response.statusCode = HttpStatus.ok;
      response.headers.set(HttpHeaders.contentTypeHeader, _mimeTypeFor(relative));
      response.headers.set(HttpHeaders.cacheControlHeader, 'public, max-age=86400');
      response.contentLength = bytes.length;
      if (request.method == 'GET') {
        response.add(bytes);
      }
      await response.close();
    } catch (_) {
      try {
        response.statusCode = HttpStatus.internalServerError;
        await response.close();
      } catch (_) {
        // 连接已断开时忽略
      }
    }
  }

  Future<Uint8List?> _loadAsset(String relative) async {
    final cached = _cache[relative];
    if (cached != null) {
      return cached;
    }
    try {
      final data = await rootBundle.load('$assetPrefix$relative');
      final bytes = data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
      _cache[relative] = bytes;
      return bytes;
    } catch (_) {
      return null;
    }
  }

  String _mimeTypeFor(String path) {
    final lower = path.toLowerCase();
    if (lower.endsWith('.html')) return 'text/html; charset=utf-8';
    if (lower.endsWith('.js')) return 'text/javascript; charset=utf-8';
    if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
    if (lower.endsWith('.wasm')) return 'application/wasm';
    if (lower.endsWith('.glb')) return 'model/gltf-binary';
    if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
    if (lower.endsWith('.svg')) return 'image/svg+xml';
    if (lower.endsWith('.png')) return 'image/png';
    return 'application/octet-stream';
  }

  /// 关闭本地服务并清空资源缓存（测试或退出时使用）。
  Future<void> dispose() async {
    final server = _server;
    _server = null;
    _cache.clear();
    await server?.close(force: true);
  }
}
