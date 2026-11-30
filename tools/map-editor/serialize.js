'use strict';

/**
 * 地图 JSON 的统一序列化。
 *
 * 为什么要有这个文件：
 * 编辑器原来直接 JSON.stringify(map, null, 2)，写出来是 LF、整数权重写成 85，
 * 而仓库里的地图文件是 CRLF、权重写成 85.0，于是一次保存就把整份文件重排，
 * 改一个坐标也能产生两千多行 diff（issue #28）。
 *
 * 这里沿用原文件的写法：两空格缩进、CRLF 换行、整数权重保留一位小数。
 * 编辑器与 gen_map 都用它写盘，保存前后格式一致，diff 只剩真正改动的那几行。
 */

const NEWLINE = '\r\n';

// JSON.stringify 之后再补样式，比手写序列化器简单，也不会漏掉转义
function serializeMap(map) {
  const text = JSON.stringify(map, null, 2);
  return (
    text
      // 整数权重补一位小数：\"weight\": 85 或 \"weight\": 85, 这两种结尾
      .replace(/"weight": (-?\d+)(?=[,\r\n])/g, '"weight": $1.0')
      .replace(/\n/g, NEWLINE) + NEWLINE
  );
}

module.exports = { serializeMap, NEWLINE };
