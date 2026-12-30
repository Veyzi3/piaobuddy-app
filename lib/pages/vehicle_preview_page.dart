import 'package:material_ui/material_ui.dart';

import '../models/vehicle_state_scope.dart';
import '../theme/app_colors.dart';
import '../widgets/car_viewer_3d.dart';

/// 车辆预览页（仅 Android / iOS 通过 3D 预览组件渲染，其余环境回退静态图）。
///
/// 页面内集成交互式 3D 车辆：外观 / 内饰视角切换、旋转缩放平移、点选部件高亮、
/// 车漆换色，以及车门、车窗、大灯与座舱灯控制。
class VehiclePreviewPage extends StatelessWidget {
  const VehiclePreviewPage({super.key});

  @override
  Widget build(BuildContext context) {
    final vehicle = VehicleStateScope.of(context);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        elevation: 0,
        scrolledUnderElevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 20),
          color: AppColors.textPrimary,
          onPressed: () => Navigator.of(context).pop(),
        ),
        title: const Text(
          '车辆预览',
          style: TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.w600,
            color: AppColors.textPrimary,
          ),
        ),
        centerTitle: true,
      ),
      body: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 2, 12, 12),
          child: LayoutBuilder(
            builder: (context, constraints) {
              return CarViewer3D(
                modelName: vehicle.modelName,
                height: constraints.maxHeight,
              );
            },
          ),
        ),
      ),
    );
  }
}
