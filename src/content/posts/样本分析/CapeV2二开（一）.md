---
title: CapeV2 二开（一）
pubDate: 2026-12-11
categories: ['样本分析']
description: '本文研究CapeV2沙箱的反沙箱技术，旨在绕过其反沙箱机制。CapeV2通过Nirvana机制、伪CPU核心数、NTDLL保护、睡眠跳过、硬件指纹伪装等实现反沙箱。通过IDA分析定位反沙箱代码，并利用沙箱参数调整绕过。测试证明策略有效，但需解决自动化、分支扭转及复杂场景的扩展问题。'
slug:
---

最近在研究 CapeV2 二开的一些工作，主要是针对样本反沙箱的技术，针对性地做一些反反沙箱的尝试，让样本可以在运行过程中暴露出更全面的操作过程。

先简单列出一些 CapeV2 中已经存在的反沙箱操作。（不得不说 AI 看代码就是快，只要 readme 或者 doc 写的比较健全，很快就能定位到关键信息）

### 1.capemon 编译期默认（不传任何选项即生效）

来源：`capemon/config.c → read_config()`。

| # | 操作 | 默认值 | 源码锚点 |
|---|---|---|---|
| 1 | PIC syscall hook（微软 Nirvana 机制）：捕获 direct + indirect syscall，识别 SysWhispers2/3/4（含 XOR 加密 SSN 表），SSN→名称走 ntdll 异常目录(x64)/CFG 表(x86)，过滤 ntdll/win32u/user32/kernelbase | `syscall=1` | `CAPE\InstrCallback.c:1358`（NirvanaInit）、`:966`（IsIndirectSyscall）、`:127`（DecodeSsnAtInstruction） |
| 2 | 伪 CPU 核数：patch GetSystemInfo **且** WMI `Win32_Processor` 双路 | `spoofed_cpu_count=4` | config.h:37、hook_misc.c:804、hook_wmi.c:115 |
| 3 | ntdll 代码页写保护 + remap 保护（对抗 ntdll unhooking / hook patch 扫描） | `ntdll_protect=1`、`ntdll_remap=1` | config.h:159/168 |
| 4 | sleep 跳过（10s 预算，仅前 5s 窗口）+ `time_skipped` 记账供时钟查询伪造 | `sleep_skip_seconds=10` | config.c:1582、hook_sleep.c（MAX_SLEEP_SKIP_DIFF 5000） |
| 5 | 硬件指纹内建默认串（应答 WMI 硬件查询）：主板 ASUS PRIME Z390-A、磁盘 Samsung SSD 860 EVO、BIOS AMI，均含序列号 | 见 config.c:1562-1569 | config.c:1562-1569 |
| 6 | hook 形态 64 位默认 `HOOK_JMP_INDIRECT`；`hook_restore=1`；`protected_pids=1`；debugger 引擎 `debugger=1`；unpacker/injection 被动捕获默认开 | — | config.c:1546-1560 |

PIC 关键细节：

- `TrackSyscallCallerRegion`：对发起 indirect syscall 的内存区域自动追踪 + dump → syscall 滥用者直接变成脱壳信号（InstrCallback.c:1170）
- 2023-03-21 上线（CAPEv2 changelog.md:834），2026-05-05 仍在打磨 dll filtering + kernelbase（changelog.md:145）

### 2.上游可用、需按任务选项开启（config.c 全量 ~90 个 key 已枚举）

与 `capeverify/options_catalog.py` 对应：

- **环境伪装增强**：`fake-rdtsc`（Trace.c:2265 单步 trace 中改 RDTSC 返回值）、`nop-rdtscp`（Debugger.c:854 命中即 NOP）、`wmi-board-vendor/product/serial`、`wmi-bios-vendor/serial`、`wmi-disk-model/serial`（逐任务覆盖硬件指纹）、`sysvol_ctimelow/high`（系统卷时间）
- **hook 隐蔽**：`zerohook`、`minhook`、`hook-protect`、`ntdll-unhook`、`disable-hook-content`(1/2)、`unhook-apis`、`unhook-on-terminate`、`exclude-apis`/`exclude-dlls`、`hook-type=direct/indirect/safe`
- **调试器级 bypass 工具箱**：`patch=<addr>:<hex>`（config.c:432，解析期即写内存，非 ASLR 样本可直接用）、`bp0-3`/`bpva0-3`/`hc0-3`/`instr0-3`、`action0-3`（ActionDispatcher 34 种动作：Skp/Nop/Jump/GoTo/SetEax~SetDst/Dump:/Scan/SetBp0-3/String/Sleep，Trace.c:1135）、`break-on-return/jit`、`trace-all`、`softbpmode`、`ttd`、`base-on-alloc/caller`
- **采集扩展**：`yarascan`、`amsidump`（Win10+）、`tlsdump`、`regdump`、`dump-crypto`/`dump-keys`/`dump-config-region`、`jit-dumps`、`unpacker=2`（主动脱壳）、`dump-on-api`、`no-iat`、`go-hooks`、`full-logs`/`force-flush`/`api-cap`/`api-rate-cap`

### 3. CAPEv2 host 层辅助模块

- `disguise = yes`：伪造分析日期 + 注册表机器标识（ProductId、**随机 MachineGuid**）+ 最近文档 MRU 伪造 + Netbios/LMHOSTS 调整 → 反"机器一致性/使用痕迹"检测（analyzer\windows\modules\auxiliary\disguise.py）
- `human_windows = yes`：鼠标/键盘行为模拟 → 反"无人交互"检测
- `browser = yes`、`digisig = yes`；`amsi` 辅助模块关但 `web.conf` 里 `amsidump = yes`；sysmon/curtain/evtx/tlsdump/procmon/截图全部关

注：上面整理的这些在刚上手的时候只需要大概知道有这些东西就行了，实际上测试出具体反沙箱类型之后再查表也不迟。实践才是最好的老师，光背表一点用都没有。

之前有写过 [TeslaCrypt样本分析](/posts/样本分析/teslacrypt样本分析/) 这次要绕过的就是其中的反沙箱操作，让样本能够正常地执行完整流程。

简单展示一下测试的内容，按照提交顺序应该是从下往上看（不看第一行，第一行是我的测试内容）：

![](/CapeV2/1/test.png)

这里仅参考 API 调用数对反沙箱存在与否和绕过情况进行评判，这个属于常规特征，后续如果遇到了特殊情况会具体分析。

最底下的一行就是第一次在沙箱中运行的结果，红框中的第一行是定位问题并设定好反反沙箱方案后的结果。显而易见，api 调用数大量增加，证明策略在很大程度上是成功的。

### 反反沙箱的方法

关于如何定位并控制带有反沙箱操作的样本，让它能够执行我们真正想要看到的内容。

首先是定位，这个目前我是采用 ida 人工分析的方法来对关键步骤进行定位，然后 Cape 沙箱可以自由设定参数，让样本在特定断点扭转分支。

这个方法并非完美，首先最大的问题就是它需要进行自动化处理，否则体现不了沙箱的优势；其次，样本在扭转分支的过程中很可能遇到扭转导致无法正常运行的情况，这一点需要纳入考虑；最后，当前的测试都是在单文件，单进程&线程的情况下测试的，更加复杂的情况仍然需要进一步扩展，必要情况下需要对沙箱的源文件（包括 capemon 和 CAPEv2 进行修改）

目前正在进行这部分工作，参考一篇论文，目前只完成了复现，但是论文没有提供源码且在实际应用中有一些不可忽视的问题，目前正在优化中，后续有进一步产出后我会继续记录。