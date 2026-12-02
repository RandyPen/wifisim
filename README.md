# WiFiSim

在浏览器用住房照片建立可编辑户型（最多四层），直接计算 2.4、5、6 GHz 的三维覆盖，调整无线节点摆位并用实测 RSSI 验证。

## 本地运行

```sh
bun run dev
```

打开终端打印的本地网址。示例户型和所有信号计算无需账号。照片建模与个性化选购建议使用自己的 Kimi 开放平台 API Key 和对应账号地区，模型为 `kimi-k3.1-pro`。浏览器将图片缩放并转换为 JPEG，通过站点 Worker 转发给 Moonshot。应用代码不持久化照片或 Key。选购接口只转发数值摘要和用户需求。

## 模型说明

照片功能采用 Kimi 视觉推断，重建结果是可修改的简化模型。用户可通过已知尺寸定标，并编辑墙材、房间和墙线。模型在浏览器渲染，可导入和导出 JSON。

整屋覆盖使用对数距离路径损耗模型，按频段计入墙、门和楼板的典型损耗。模型在浏览器 Web Worker 中运行。项目尚无真实住宅验证数据或通用误差范围，覆盖样点不代表吞吐、干扰或漫游。

多层 JSON 保留顶层的一楼字段，并通过 `upperFloors` 从二楼起向上排列。所有楼层共用原点、宽度和进深。各楼层具有独立的层高、房间和墙体。上层房间的投影近似楼板范围，`openings` 可标示楼梯或挑空开口。

## 三维覆盖

整栋 3D 视图可切换室内模型、信号点云和垂直剖面。各楼层热图取离地 1.15 m 的网格，点云使用三个高度。垂直剖面显示距离所选切面最近的一列样点。更改户型、设备或摆位后自动重算。

门使用独立墙段。编辑器可指定位置、宽度、材质和门高。门扇损耗取决于材质和开闭状态，门上方墙面保持衰减。无线节点使用独立的 5 GHz 回程估算，低于 −75 dBm 时仅统计主路由覆盖。回程达标时取最强接入信号，节点采用 18 dBm 等效辐射功率假设。

多层场景可在上层的 `stairs` 中描述从下层起步点到本层平台的直梯。每段包含 `from`、`to`、`width` 和可选的 `steps`，平面坐标使用统一的米制坐标。Loft 和复式示例包含带踏步和扶手的楼梯。楼梯模型用于显示建筑结构，楼梯口的传播仍由楼板开口决定。

## 照片建模与平板透射实验

上传各层多角度照片，填写一段已知长度与对应构件。Kimi 开放 API 返回带门窗、窗台、墙厚、家具和楼梯的结构化米制场景。室内模型预览以可编辑建筑几何和程序生成的家具表现住宅。照片看不到的结构和默认材料应现场核对。

「全波实验」使用 Web Worker 中的 Rust/WASM Yee FDTD 内核求解一维无损平板，与正入射解析透射功率比较。默认 5.180 GHz、相对介电常数 4、厚 9 cm 的算例，每介质波长从 16 点加密到 48 点时，透射功率误差从约 4.44 个百分点降到约 0.50 个百分点。

常规构建使用随仓库提交的 WASM 二进制。修改 Rust 内核时，重新编译并运行数值一致性测试：

```sh
rustup target add --toolchain stable wasm32-unknown-unknown
rustup run stable rustc --target wasm32-unknown-unknown --crate-type cdylib --edition 2021 \
  -C opt-level=3 -C panic=abort -C strip=symbols -o slab-fdtd.wasm slab-fdtd-wasm.rs
bun test slab-fdtd.test.ts
```

## 科学验证

在「科学验证」导入含 `floor,x_m,y_m,height_m,rssi_dbm,split` 的 CSV。楼层从 1 开始，高度以本层地板为基准。固定 AP、信道、带宽、终端、门状态与发射功率。每个测点可先取多次读数的中位数，再事先分为 `calibration` 与 `holdout`。当前报告验证固定摆位的空间预测。若要证明推荐能泛化到新摆位，另测完整的 AP 摆位做留出对照。

浏览器在原始 XYZ 测点运算。模型在校准点拟合常数偏差，在独立留出点比较校准前后的 MAE、RMSE、方向偏差和覆盖门槛误判。可下载含配置、预测和测量的 JSON 报告。

公开实测基准使用 Milosheski 等人的 [室内 RSSI 数据](https://zenodo.org/records/20411480)。从空置办公室的 8 个 AP 位置做逐摆位留出。固定距离指数 (n=3) 的留出 MAE 为 6.86 dB，端到端住宅模型需另外使用配准场景与真实测点验证。可下载原始 `pcd_rssi_toolbox.zip` 并复跑：

```sh
pip install h5py
python benchmark_public.py pcd_rssi_toolbox.zip --out public-baseline.json
```

## 覆盖结果和天线参数

商业路由器用报告的传导功率与峰值增益估算等效辐射功率，并以全向近似计算。自定义路由可选各向同性、短偶极子或通用定向衰减模型，支持方位角和俯仰角。

## TP-Link Archer C7 V5 (US)

默认示例使用 FCC ID TE7C7V5 的实验室配置。选择通用自订天线可改变发射功率或选择 6 GHz。两频段均使用各自 Appendix C 的 20 MHz、MCS0、三端口传导总功率。功率参数适用对应硬件版本、地区和测试模式。

| 频段 | 信道与模式 | 传导总功率 | 报告方向性增益 |
| --- | --- | --- | --- |
| 2.4 GHz | ch 6 / 2437 MHz / 802.11n HT20 | 24.75 dBm | 3 dBi |
| 5 GHz | ch 36 / 5180 MHz / 802.11ac VHT20 | 25.76 dBm | 5 dBi |

数据来源是 Sporton [FR792923AA](https://fccid.io/TE7C7V5/Test-Report/TE7C7V5-RF-test-report-2-4GHz-1207-3665226.pdf) 和 [FR792923AB](https://fccid.io/TE7C7V5/Test-Report/TE7C7V5-RF-test-report-5GHz-1207-3665241.pdf) §1.1.2 与 Appendix C。报告提供偶极子类型、峰值增益与传导功率。浏览器将传导总功率和峰值增益用于单发射机的全向近似。

## 其他 TP-Link 路由器

Archer AX55 V4、AX73 V2 与 AXE75 V1 采用对应美版硬件的 FCC 测试数据。2.4 GHz 使用信道 6，5 GHz 使用信道 36，AXE75 的 6 GHz 使用信道 33。三个新型号均使用 HE20 MCS0 的总传导功率及非波束成形天线增益。页面按所选频段链接到对应实验报告。频段间或设备间比较应以这些实验配置为前提。

Archer AX20 V3 采用其 [FCC 申报](https://fccid.io/2AXJ4AX20V3) 明确引用的 Archer AX55 早期版本测试数据，覆盖 2.4 GHz 信道 6 与 5 GHz 信道 36。Archer BE550 V2 使用其 [FCC 申报](https://fccid.io/2BH7FBE550V2) 中的 EHT20 MCS0 数据，覆盖 2.4 GHz 信道 6、5 GHz 信道 36 与 6 GHz 信道 45，按单频段、20 MHz 仿真。
