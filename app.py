# app.py
from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from build123d import *
import uuid
import uvicorn
import tempfile  # Thư viện tạo file tạm hệ thống
import os

app = FastAPI()

# Cấu hình CORS để Frontend kết nối mượt mà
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
    try:
        # 1. Đọc luồng dữ liệu bytes từ file upload
        content = await file.read()
        
        # 2. Tạo một file tạm trên ổ cứng và ghi dữ liệu vào
        with tempfile.NamedTemporaryFile(delete=False, suffix=".step") as tmp_file:
            tmp_file.write(content)
            tmp_path = tmp_file.name # Lấy đường dẫn vật lý của file tạm

        # 3. Đưa đường dẫn file tạm vào import_step (OpenCascade đọc cực mượt)
        shape = import_step(tmp_path)
            
        edges_data = []
        # Duyệt qua từng Cạnh (Edge) của Model để lấy chiều dài mm
        for i, edge in enumerate(shape.edges()):
            edge_id = f"edge_{uuid.uuid4().hex[:8]}"
            
            # Lấy mẫu điểm dọc theo cạnh để vẽ wireframe 3D
            # num_points = max(2, int(edge.length * 2) + 5)
            num_points = max(2, min(100, int(edge.length * 0.5) + 5))
            points = []
            for j in range(num_points):
                t = j / (num_points - 1)
                p = edge.position_at(t)
                points.append([p.X, p.Y, p.Z])
            
            edges_data.append({
                "id": edge_id,
                "length": round(edge.length, 2), # Đơn vị mm
                "points": points
            })
            
        return {"success": True, "filename": file.filename, "edges": edges_data}
        
    except Exception as e:
        return {"success": False, "error": str(e)}
        
    finally:
        # 4. Dù thành công hay lỗi, luôn xóa file tạm để giải phóng bộ nhớ ổ cứng
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=7000)