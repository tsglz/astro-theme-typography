---
title: linux虚拟机配置
pubDate: 2026-12-15
categories: ['Environment']
description: 'todo'
slug:
draft: true
---

最近简单地系统性学习一些 linux 系统上的操作，作为扩充安全学习的第一步吧。

这里使用的是 ubuntu-24.04.5.1-desktop-amd64.iso 这个镜像，其他配置如下图所示（其实不用这么多，不过我希望我学习的时候不会太卡，所以多给了点）：

<img src ="/linux/settings.png">

然后基本配置，更新什么的按照自己的喜好来就行。

提一下换源：

首先备份原有源：

```bash
sudo cp /etc/apt/sources.list.d/ubuntu.sources /etc/apt/sources.list.d/ubuntu.sources.bak
```

Ubuntu 24.04 不再使用传统的 /etc/apt/sources.list，而是使用 /etc/apt/sources.list.d/ubuntu.sources。可以使用文本编辑器打开：

```bash
sudo nano /etc/apt/sources.list.d/ubuntu.sources
```

将原配置注释掉，改为如下所示：

```bash
#Types: deb
#URIs: http://cn.archive.ubuntu.com/ubuntu/
#Suites: noble noble-updates noble-backports
#Components: main restricted universe multiverse
#Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

#Types: deb
#URIs: http://security.ubuntu.com/ubuntu/
#Suites: noble-security
#Components: main restricted universe multiverse
#Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

# 更改为 中科大源

Types: deb
URIs: http://mirrors.ustc.edu.cn/ubuntu/
Suites: noble noble-updates noble-security
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
```

保存并退出：按下 Ctrl + O 保存文件。 系统会提示确认文件名，按 Enter 确认。 按下 Ctrl + X 退出编辑器。

然后更新软件包列表：

```bash
sudo apt update
```

升级软件：

```bash
sudo apt upgrade
```

