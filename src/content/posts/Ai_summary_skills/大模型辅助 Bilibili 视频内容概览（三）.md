---
title: 大模型辅助 Bilibili 视频内容概览（三）
pubDate: 2026-12-14
categories: ['Ai_summary_skills']
description: '解决上一篇的五个问题：批量总结视频、对音频模糊但有字幕的视频进行OCR识别、对音频和字幕都模糊的视频进行修复、对论文导读视频进行内容提纯（未完成）、对过长的内容进行预处理以提高效率。工具通过合并配置、使用PyQt界面，并优化路径选择（优先音频识别）来实现这些功能，并支持跳过已处理任务和错误重试。'
slug:
---



这一篇我鸽了很久，本来是去年12月应该写出来的，但是遇到了一些事情就搁置了。后面因为其他事务分心了，并且项目经过了一些很重要的重组和调整，所以一直在想怎么拆分博客。

上一篇结尾说要解决 5 个问题：

1. 实现批量总结。
2. 对音频模糊但是有字幕的视频实现OCR文字识别。
3. 对音频模糊且难以提取字幕的视频尝试修复。
4. 对论文导读类视频的拆解，只提取笔者感兴趣的部分，其他全部丢弃，对接收信息进行提纯。
5. 对过长的内容可能需要进行预处理，节省token的同时，提高大模型提炼的准确度。

接下来会拆开讲一讲怎么做的。

在上一篇中结构还是非常简单的：

```bash
[Bili_ai_fast_get]
    deepseek_llm.py
    get_subtitle.py
    main.py
    zhipu_llm.py
```

改完之后，现在是：

```bash
[Bili_video2conclusion]
    main.py
    config.yaml
    urls.txt
    src/
        get_subtitle.py
        batch_processor.py
        download.py
        main_ocr_combined.py
        repair.py
        audio_recognition.py
        zhipu_llm.py
        deepseek_llm.py
        xiaomi_llm.py
        google_llm.py
        ui/
```

Cookie、模型、运行路径选择，现在都合并进 `config.yaml`，方便配置和管理。

`get_subtitle.py`、`main.py` 和两个模型文件保留，字幕和总结挪进 `src/`。新增批量状态、下载、OCR、文本修复、Whisper，以及 PyQt 界面。`batch.enabled` 打开时，入口直接读 `urls.txt`；关掉才进原来的交互菜单。

链接输入后的实际路径：

```bash
urls.txt
  → 没写分 P 的合集先展开
  → 拉官方字幕
       成功 → 总结
       失败 → audio：只下音频 → Whisper → 总结
            → ocr：下视频 → 底部字幕带识别 → 剥掉帧号和框 → 总结
```

字幕失败的运行路径，要看 `audio.prefer_method`，`audio` 和 `ocr` 二选一（通过配置文件自己选，可能因为模型问题，我发现 audio，即音频识别准确率相当高，且速度也更快，所以目前基本上都使用 audio 模式了）。官方字幕总结的文件名还带着模型名（`_output_zhipu.md` 这种），OCR 和音频走 `_summary.md`，但是重组的时候会收敛成同一类型名称。

## 1. 批量总结

上一篇还是一次处理一个链接的阶段。现在 `urls.txt` 一行一条，空行和 `#` 开头的注释跳过，链接里的 `?p=` 会当成分 P。没写 p 的，先查分 P 列表；多于一集就把每一集写回 `urls.txt`，再逐条跑。公开课这种合集不用复制每一集链接自己手动修改分片就能拉取了。

每条任务的状态记在 `output/task_status.json` 里。中断之后再跑，已经总结完的会跳过，并把对应链接从 `urls.txt` 里删掉。

```python
class TaskStatus:
    PENDING = "pending"
    SUBTITLE_SUCCESS = "subtitle_success"
    SUBTITLE_FAILED = "subtitle_failed"
    VIDEO_DOWNLOADED = "video_downloaded"
    OCR_SUCCESS = "ocr_success"
    OCR_FAILED = "ocr_failed"
    AUDIO_SUCCESS = "audio_success"
    AUDIO_FAILED = "audio_failed"
    SUMMARY_SUCCESS = "summary_success"
    SUMMARY_FAILED = "summary_failed"
```

跳过判断：

```python
status = task_status.get(task_key, TaskStatus.PENDING)
if status == TaskStatus.SUMMARY_SUCCESS:
    print(f"[*] 任务已完成，跳过...")
    remove_url_from_file(task['url'])
    continue
```

总结如果只写出一行报错（429、请求被拒绝这类），会当成无效结果删掉重试，避免一个失败被记成“已经做完”。

## 2. 音频糊，但画面上有字幕

口播、研报解读一类视频，字通常压在画面底部。默认每 0.5 秒取一帧，只看高度 60% 到底边这一条识别条。变化的像素不够，这一帧则不做识别；否则把整条横条交给 RapidOCR，检测和识别一起做，一帧留下一句主字幕。同一句跨帧重复的丢掉。「对」「没错」「好的」「拜拜」这种短句单独留白名单，避免被当成噪声滤掉。

裁字幕和判断字幕是否变化：

```python
def get_subtitle_strip(frame, top_ratio=0.60, bottom_ratio=1.0):
    h, w = frame.shape[:2]
    y0 = int(h * top_ratio)
    y1 = int(h * bottom_ratio)
    strip = frame[y0:y1, :]
    return strip, (0, y0, w, y1 - y0)


def subtitle_band_has_change(prev_gray, gray, frame_shape, top_ratio=0.60, min_pixels=400):
    h = frame_shape[0]
    y0 = int(h * top_ratio)
    diff = cv2.absdiff(prev_gray[y0:, :], gray[y0:, :])
    _, mask = cv2.threshold(diff, 25, 255, cv2.THRESH_BINARY)
    return cv2.countNonZero(mask) >= min_pixels
```

这一轮一个字都没写出来，就把识别条上沿抬到 45% 再跑一遍。TED 一类字幕偏上的，在配置里把 `ocr_subtitle_band_top` 再调低。纯英文字幕目前会在质量过滤里被丢弃，因为部分视频存在英文的水印，且小模型对这类水印的去除效果非常差，如果是英文音频采用 audio 模式识别会更有优势。

原始结果一行三条，帧号、框、文本：

```
15	0,358,854,120	哈喽大家好
```

## 3. 音频糊，字幕也难抽

这里修的是稿，不是把糊掉的声音变清晰。官方字幕拿不到之后分两条。

一条改听。`prefer_method` 设成 `audio` 时只下音频，ffmpeg 转成 16k 单声道，再用 Whisper（默认 `small`）转写。糊音频、静音段上，它经常把同一句话复制很多遍。所以默认关掉 `condition_on_previous_text`，再按压缩比、无语音概率、短句循环把坏段丢掉。同一行文本最多留两次。

```python
def _is_hallucinated_segment(text, seg, config) -> bool:
    text = (text or "").strip()
    if not text:
        return True
    if _text_compression_ratio(text) > config.compression_ratio_threshold:
        return True
    if _has_phrase_loop(text) or _has_list_repetition(text):
        return True
    no_speech = seg.get("no_speech_prob")
    logprob = seg.get("avg_logprob")
    if (
        no_speech is not None
        and no_speech > config.no_speech_threshold
        and logprob is not None
        and logprob < config.logprob_threshold
    ):
        return True
    return False
```

整篇里如果某一行占比超过 30%，就换更严的温度和 beam 重跑，最多两次。还是那样，就留下最后一次结果，提示换语言或者换更大的模型。

另一条修 OCR 出来的碎字。`repair.py` 先做规则清洗，去掉多余空白和连续重复的字，再给每一行打分。乱码比例高、中文占比太低、出现「同一小段重复三四次」，分数都会往下掉。低于 0.7 才把这一行送去纠错，够格的行不调用模型。纠错提示词压成一句，避免把规则重复塞进每一次请求：

```python
def _build_prompt(self, text: str) -> str:
    return f"""修复OCR文本，只输出结果：
{text}"""
```

本地模型走这句；走智谱、DeepSeek、小米或 Gemini 时，换的是同一意图的纠错提示，仍然只改明显错字，不重写句子。同样的文本按哈希进缓存，字幕里反复出现的句子不会反复打接口。

这块和批量路径尚未对齐。批量 OCR 在 `chinese_only` 关掉时，只剥掉帧号和框，然后直接总结，不走上面的逐行修复。逐行修复挂在单条 OCR 和图形界面上。配置里的 `quick_mode` 已经读进来了，分支还没接到主流程上。所以修复函数在，批量跑的时候多数用不上。

## 4. 论文导读，只留感兴趣的部分

没做，最近太忙了干不动了。

下面是一些提示词：

```python
"【信息保留要求】\n"
"- 优先保证信息完整性，而非极限压缩\n"
"- 保留关键事实、原因、过程、结果和结论\n"
"- 多个事件、观点或结论应分别总结，不得合并\n"
"- 仅删除重复内容、无意义修饰和口语化表达\n"
```

过滤词表目前只拿来删水印和免责声明这种固定句子，例如某个系列片尾的「内容仅供参考，不构成投资建议」。它不知道哪一段是笔者要的。论文导读的提纯，现在还是总结完再手裁。之后若要做，得在进总结模型之前加一层：先按问题把相关段落抽出来，其余不送。

## 5. 过长的内容先预处理

1. OCR 行上的帧号和坐标不进总结，没什么用，且太烧 token；
2. 连续重复的句子只留一次；
3. 纠错只打低质量行；
4. 相同文本走缓存。

`repair.py` 里留过一段当时的瓶颈记录。整篇丢给本地小模型时，注意力开销跟着长度平方涨；一次失败再把块对半拆，调用次数会堆起来。所以纠错改成按行，不再做那种失败就继续拆的递归分块。