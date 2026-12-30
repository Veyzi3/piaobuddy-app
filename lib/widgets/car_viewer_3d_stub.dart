import 'package:material_ui/material_ui.dart';

/// 车辆 3D 预览组件（非 Android / iOS 环境占位实现）。
///
/// Android / iOS 由 `car_viewer_3d_native.dart` 渲染可交互的 three.js 模型；
/// 桌面端与 Widget 测试环境回退为静态车辆图。
class CarViewer3D extends StatelessWidget {
  const CarViewer3D({super.key, this.height = 300, this.modelName = ''});

  /// 组件高度，与原生实现保持一致的占位尺寸。
  final double height;

  /// 当前展示的车型名称（占位实现不使用）。
  final String modelName;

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
