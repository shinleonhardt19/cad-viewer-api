from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from build123d import *
import uuid
import uvicorn
import tempfile
import os
import struct

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
async def read_index():
    return FileResponse("index.html")

@app.post("/upload-step")
async def upload_step(file: UploadFile = File(...)):
    tmp_path = None
    tmp_stl = None
    try:
        content = await file.read()
        
        with tempfile.NamedTemporaryFile(delete=False, suffix=".step") as tmp_file:
            tmp_file.write(content)
            tmp_path = tmp_file.name

        shape = import_step(tmp_path)
            
        # 1. Trích xuất đường biên công nghệ (Wireframe)
        edges_data = []
        for i, edge in enumerate(shape.edges()):
            edge_id = f"edge_{uuid.uuid4().hex[:8]}"
            num_points = max(2, min(100, int(edge.length * 0.5) + 5))
            points = []
            for j in range(num_points):
                t = j / (num_points - 1)
                p = edge.position_at(t)
                points.append([p.X, p.Y, p.Z])
            
            edges_data.append({
                "id": edge_id,
                "length": round(edge.length, 2),
                "points": points
            })
            
        # 2. Lưới hóa khối hình học (Tessellation) hỗ trợ cả hai định dạng ASCII và Binary
        mesh_vertices = []
        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=".stl") as tmp_stl_file:
                tmp_stl = tmp_stl_file.name
            
            # Xuất lưới tam giác với độ mịn tiêu chuẩn công nghiệp
            export_stl(shape, tmp_stl, linear_deflection=0.3, angular_deflection=0.2)
            
            with open(tmp_stl, 'rb') as f:
                start_bytes = f.read(5)
                f.seek(0)
                
                is_ascii = False
                if start_bytes == b'solid':
                    # Kiểm tra xem đây là file ASCII thực sự hay file Binary có chứa chuỗi "solid" ở header
                    sample = f.read(2000)
                    f.seek(0)
                    if b'facet' in sample or b'outer' in sample:
                        is_ascii = True
                
                if is_ascii:
                    # Đọc và giải mã dữ liệu định dạng STL ASCII (Văn bản thuần)
                    text = f.read().decode('utf-8', errors='ignore')
                    for line in text.splitlines():
                        line_str = line.strip()
                        if line_str.startswith('vertex'):
                            parts = line_str.split()
                            if len(parts) >= 4:
                                try:
                                    mesh_vertices.extend([float(parts[1]), float(parts[2]), float(parts[3])])
                                except ValueError:
                                    pass
                else:
                    # Đọc và giải mã dữ liệu định dạng STL Binary (Nhị phân)
                    f.read(80) # Bỏ qua header nhị phân
                    num_triangles_bytes = f.read(4)
                    if len(num_triangles_bytes) == 4:
                        num_triangles = struct.unpack('<I', num_triangles_bytes)[0]
                        for _ in range(num_triangles):
                            facet = f.read(50)
                            if len(facet) < 50:
                                break
                            # Bỏ qua Vector pháp tuyến (12 bytes), trích xuất 3 đỉnh tam giác (36 bytes)
                            v1 = struct.unpack('<fff', facet[12:24])
                            v2 = struct.unpack('<fff', facet[24:36])
                            v3 = struct.unpack('<fff', facet[36:48])
                            mesh_vertices.extend(v1)
                            mesh_vertices.extend(v2)
                            mesh_vertices.extend(v3)
        except Exception as mesh_err:
            print(f"Lưu ý: Không thể sinh cấu trúc khối đặc, chuyển cấu hình về dạng dây đơn thuần. Chi tiết: {mesh_err}")
            mesh_vertices = []

        return {
            "success": True, 
            "filename": file.filename, 
            "edges": edges_data,
            "mesh_vertices": mesh_vertices
        }
        
    except Exception as e:
        return {"success": False, "error": str(e)}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)
        if tmp_stl and os.path.exists(tmp_stl):
            os.remove(tmp_stl)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=7000)