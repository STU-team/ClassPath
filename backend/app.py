import json
import heapq
import os
import re
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS

app = Flask(__name__)
CORS(app)

MAP_FILE = os.path.join(os.path.dirname(__file__), 'building_E_simplified_map.json')
ALLOW_FLOORS = {1, 2, 3, 4, 5, 6, 7, 8}
FRONTEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'frontend')


def load_map():
    with open(MAP_FILE, 'r', encoding='utf-8') as f:
        data = json.load(f)

    nodes = []
    edges = []
    floor_of_node = {}
    type_of_node = {}

    for floor in data.get("floors", []):
        fnum = floor.get("floor")
        if fnum not in ALLOW_FLOORS:
            continue
        for node in floor.get("nodes", []):
            nodes.append(node)
            floor_of_node[node["id"]] = fnum
            type_of_node[node["id"]] = node.get("type", "unknown")
        edges.extend(floor.get("edges", []))

    for ve in data.get("vertical_connections", []):
        edges.append({"node1": ve["from"], "node2": ve["to"], "weight": ve["weight"]})

    node_ids = {n["id"] for n in nodes}
    valid_edges = [e for e in edges if e["node1"] in node_ids and e["node2"] in node_ids]

    pos = {n["id"]: (n["x"], n["y"]) for n in nodes}
    adj = {nid: [] for nid in node_ids}
    for e in valid_edges:
        n1, n2, w = e["node1"], e["node2"], e["weight"]
        adj[n1].append((n2, w))
        adj[n2].append((n1, w))

    return pos, adj, sorted(node_ids), floor_of_node, type_of_node


pos_map, adj_map, all_ids, floor_of_node, type_of_node = load_map()


def heuristic(a, b):
    x1, y1 = pos_map[a]
    x2, y2 = pos_map[b]
    return abs(x1 - x2) + abs(y1 - y2)


def a_star(start, end):
    heap = []
    heapq.heappush(heap, (0, start))
    came_from = {}
    g = {n: float("inf") for n in adj_map}
    g[start] = 0
    f = {n: float("inf") for n in adj_map}
    f[start] = heuristic(start, end)

    while heap:
        current_f, cur = heapq.heappop(heap)
        if cur == end:
            path = []
            while cur in came_from:
                path.append(cur)
                cur = came_from[cur]
            path.append(start)
            return path[::-1]
        if current_f > f[cur]:
            continue
        for neighbor, w in adj_map[cur]:
            new_g = g[cur] + w
            if new_g < g[neighbor]:
                came_from[neighbor] = cur
                g[neighbor] = new_g
                f[neighbor] = new_g + heuristic(neighbor, end)
                heapq.heappush(heap, (f[neighbor], neighbor))
    return None


# ---------- 路径文字说明 ----------
def get_floor(node_id):
    if node_id in floor_of_node:
        return floor_of_node[node_id]
    m = re.search(r"_(\d+)F_", node_id)
    if m:
        return int(m.group(1))
    m = re.search(r"_F(\d+)_", node_id)
    if m:
        return int(m.group(1))
    m = re.match(r"(\d)N\d+", node_id)
    if m:
        return int(m.group(1))
    m = re.match(r"(\d)\d{2}$", node_id)
    if m:
        return int(m.group(1))
    return None


def is_elevator(node_id):
    return type_of_node.get(node_id) == "elevator"


def is_classroom(node_id):
    return type_of_node.get(node_id) == "classroom"


def is_vertical_move(a, b):
    return is_elevator(a) and is_elevator(b) and get_floor(a) != get_floor(b)


def elevator_name(node_id, with_floor=False):
    side = "北侧" if node_id.startswith("North_") else "南侧" if node_id.startswith("South_") else ""
    lr = "左" if node_id.endswith("_left") else "右" if node_id.endswith("_right") else ""
    floor = get_floor(node_id)
    floor_text = f"{floor}楼" if with_floor and floor else ""
    return f"{floor_text}{side}{lr}电梯"


def node_name(node_id):
    if is_classroom(node_id):
        return f"{node_id}教室"
    if is_elevator(node_id):
        return elevator_name(node_id, with_floor=True)
    floor = get_floor(node_id)
    if floor:
        return f"{floor}楼走廊"
    return node_id


def edge_direction(a, b, min_len=30):
    x1, y1 = pos_map[a]
    x2, y2 = pos_map[b]
    dx = x2 - x1
    dy = y2 - y1
    if abs(dx) < min_len and abs(dy) < min_len:
        return None

    if abs(dx) >= abs(dy):
        return "东" if dx > 0 else "西"
    return "南" if dy > 0 else "北"


def get_walk_directions(block):
    directions = []
    for i in range(len(block) - 1):
        if is_vertical_move(block[i], block[i + 1]):
            continue
        d = edge_direction(block[i], block[i + 1])
        if d and (not directions or directions[-1] != d):
            directions.append(d)
    return directions


def direction_text(directions):
    if not directions:
        return "沿地图标出的路线前进"
    if len(directions) == 1:
        return f"向{directions[0]}前进"
    if len(directions) == 2:
        return f"先向{directions[0]}，再向{directions[1]}前进"
    middle = "，".join(f"再向{d}" for d in directions[1:-1])
    return f"先向{directions[0]}，{middle}，最后向{directions[-1]}前进"


def describe_walk(block, is_first_block=False):
    start = block[0]
    end = block[-1]
    floor = get_floor(start) or get_floor(end)
    floor_text = f"{floor}楼" if floor else "当前楼层"
    dirs = direction_text(get_walk_directions(block))

    if is_first_block and is_classroom(start):
        prefix = f"从{node_name(start)}出门后"
    elif is_elevator(start):
        prefix = f"从{elevator_name(start, with_floor=True)}出来后"
    else:
        prefix = f"从{node_name(start)}出发后"

    if is_elevator(end):
        suffix = f"到达{elevator_name(end, with_floor=False)}。"
    elif is_classroom(end):
        suffix = f"到达{node_name(end)}。"
    else:
        suffix = f"到达{node_name(end)}。"

    return f"{prefix}，沿{floor_text}走廊{dirs}，{suffix}"


def build_readable_route(path):
    steps = []
    key_points = []

    def add_key(node_id):
        if is_classroom(node_id):
            name = node_name(node_id)
        elif is_elevator(node_id):
            name = elevator_name(node_id, with_floor=True)
        else:
            return
        if not key_points or key_points[-1] != name:
            key_points.append(name)

    add_key(path[0])
    i = 0

    while i < len(path) - 1:
        if is_vertical_move(path[i], path[i + 1]):
            j = i + 1
            while j < len(path) - 1 and is_vertical_move(path[j], path[j + 1]):
                j += 1
            start_floor = get_floor(path[i])
            end_floor = get_floor(path[j])
            steps.append(f"乘坐{elevator_name(path[i], with_floor=False)}，从{start_floor}楼到{end_floor}楼。")
            add_key(path[j])
            i = j
        else:
            j = i + 1
            while j < len(path) - 1 and not is_vertical_move(path[j], path[j + 1]):
                j += 1
            block = path[i:j + 1]
            steps.append(describe_walk(block, is_first_block=(i == 0)))
            add_key(block[-1])
            i = j

    return {
        "steps": steps,
        "summary": " → ".join(key_points)
    }


def build_route_segments(path):
    segments = []
    i = 0

    while i < len(path) - 1:
        if is_vertical_move(path[i], path[i + 1]):
            j = i + 1
            while j < len(path) - 1 and is_vertical_move(path[j], path[j + 1]):
                j += 1

            segments.append({
                "type": "elevator",
                "elevatorName": elevator_name(path[i], with_floor=False),
                "fromFloor": get_floor(path[i]),
                "toFloor": get_floor(path[j]),
                "fromNode": path[i],
                "toNode": path[j]
            })
            i = j
        else:
            j = i + 1
            while j < len(path) - 1 and not is_vertical_move(path[j], path[j + 1]):
                j += 1

            block = path[i:j + 1]
            floor = get_floor(block[0]) or get_floor(block[-1])
            segments.append({
                "type": "walk",
                "floor": floor,
                "startNode": block[0],
                "endNode": block[-1],
                "startLabel": node_name(block[0]),
                "endLabel": node_name(block[-1]),
                "text": describe_walk(block, is_first_block=(i == 0)),
                "points": [
                    {
                        "nodeId": nid,
                        "x": pos_map[nid][0],
                        "y": pos_map[nid][1]
                    }
                    for nid in block
                ]
            })
            i = j

    return segments


@app.route("/api/getAllNodes")
def api_nodes():
    return jsonify({"code": 200, "data": all_ids})


@app.route("/api/calcPath", methods=["POST"])
def api_path():
    req = request.get_json()
    start = req.get("start")
    end = req.get("end")

    if start not in pos_map or end not in pos_map:
        return jsonify({"code": 400, "msg": "节点不存在"})

    path = a_star(start, end)
    if not path:
        return jsonify({"code": 404, "msg": "无路径"})

    floor_path = {}
    for nid in path:
        fnum = get_floor(nid)
        if fnum is None:
            continue
        fkey = f"floor_{fnum}"
        if fkey not in floor_path:
            floor_path[fkey] = []
        floor_path[fkey].append({
            "nodeId": nid,
            "x": pos_map[nid][0],
            "y": pos_map[nid][1]
        })

    readable = build_readable_route(path)

    return jsonify({
        "code": 200,
        "originPath": path,
        "readablePath": readable["summary"],
        "readableSteps": readable["steps"],
        "routeSegments": build_route_segments(path),
        "floorPath": floor_path
    })


@app.route('/')
def index():
    return send_from_directory(FRONTEND_DIR, 'index.html')


@app.route('/<path:path>')
def static_files(path):
    return send_from_directory(FRONTEND_DIR, path)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
