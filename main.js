const container = document.getElementById('canvas-holder');
const scene = new THREE.Scene();

// Cấu hình không gian bao quát cực lớn chống lỗi clipping mặt phẳng gần xa khi zoom
const camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 3000000);
camera.position.set(400, 400, 500);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container.appendChild(renderer.domElement);

// Chiếu sáng phức hợp đa hướng để làm nổi khối mô hình đặc (Solid 3D View)
const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);
const dirLight1 = new THREE.DirectionalLight(0xffffff, 0.6);
dirLight1.position.set(2000, 4000, 3000);
scene.add(dirLight1);
const dirLight2 = new THREE.DirectionalLight(0xffffff, 0.3);
dirLight2.position.set(-2000, -4000, -3000);
scene.add(dirLight2);

// Grid thế giới rộng 10 mét, mỗi ô vuông lớn đại diện cho 100mm thực tế máy cắt
const gridHelper = new THREE.GridHelper(10000, 100, 0xcbd5e1, 0xe2e8f0);
gridHelper.position.y = -0.5; 
scene.add(gridHelper);

const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;

// Tạo công cụ Gizmo dịch chuyển mô hình
const transformControls = new THREE.TransformControls(camera, renderer.domElement);
scene.add(transformControls);
// Tắt tạm thời OrbitControls khi đang kéo chuột vào mũi tên dịch chuyển để tránh xung đột hướng nhìn
transformControls.addEventListener('dragging-changed', (e) => {
    controls.enabled = !e.value;
});

// Nhóm quản lý độc lập toàn bộ các mô hình nạp vào
const modelGroup = new THREE.Group();
scene.add(modelGroup);

let allEdgesMap = {}; 
let selectedEdges = new Set();
let hoveredEdge = null;
let currentMode = 'select'; // hai chế độ hoạt động: 'select' hoặc 'move'

const raycaster = new THREE.Raycaster();
raycaster.params.Line.threshold = 1.5; 
const mouse = new THREE.Vector2();

// Tiếp nhận luồng nạp tệp đa cấu kiện
document.getElementById('file-input').addEventListener('change', async (e) => {
    const files = e.target.files;
    if (files.length === 0) return;

    document.getElementById('clear-canvas-btn').classList.remove('hidden');

    for (let file of files) {
        const formData = new FormData();
        formData.append('file', file);

        try {
            const response = await fetch('/upload-step', { method: 'POST', body: formData });
            const data = await response.json();
            
            if (data.success) {
                renderStepModel(data.edges, data.mesh_vertices);
            } else {
                alert(`Lỗi đọc tệp ${file.name}: ${data.error}`);
            }
        } catch (err) {
            alert("Mất kết nối đến trạm xử lý Python.");
        }
    }
    e.target.value = '';
});

// Đổ dữ liệu phân rã tệp lập thành nhóm thực thể riêng biệt
function renderStepModel(edges, meshVertices) {
    const fileGroup = new THREE.Group(); 

    const showSolid = document.getElementById('toggle-solid').checked;
    const showWire = document.getElementById('toggle-wireframe').checked;

    // Dựng khối bề mặt đặc (ĐÃ SỬA ĐỔI CHẤT LIỆU HIỂN THỊ)
    if (meshVertices && meshVertices.length > 0) {
        const meshGeometry = new THREE.BufferGeometry();
        meshGeometry.setAttribute('position', new THREE.Float32BufferAttribute(meshVertices, 3));
        meshGeometry.computeVertexNormals(); // Tính toán vector pháp tuyến phục vụ đổ bóng mặt phẳng

        const meshMaterial = new THREE.MeshStandardMaterial({
            color: 0xdde2e5,        // Màu xám nhôm phôi công nghiệp sáng bóng
            roughness: 0.4,         // Độ nhám thấp giúp bề mặt phản xạ ánh sáng chân thực
            metalness: 0.3,         // Tăng một chút ánh kim loại cho khối phôi cứng cáp
            side: THREE.DoubleSide, // Vẽ cả mặt trong và mặt ngoài của phôi phẳng mỏng
            transparent: false,     // TẮT trong suốt để khối đặc hoàn toàn, không lộ đường biên bên trong
            wireframe: false        // Đảm bảo không bị ép hiển thị về dạng khung dây lưới
        });
        const solidMesh = new THREE.Mesh(meshGeometry, meshMaterial);
        solidMesh.name = "solid_mesh";
        solidMesh.visible = showSolid;
        fileGroup.add(solidMesh);
    }

    // Dựng đường biên công nghệ dùng để click chọn tính thời gian
    edges.forEach(edge => {
        const geometry = new THREE.BufferGeometry();
        const positions = [];
        edge.points.forEach(p => positions.push(p[0], p[1], p[2]));
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));

        // Đường biên mặc định sẽ có màu tối hơn màu phôi để nổi bật trên nền khối đặc
        const material = new THREE.LineBasicMaterial({ color: 0x334155, linewidth: 2 });
        const line = new THREE.Line(geometry, material);
        
        line.userData = { id: edge.id, length: edge.length };
        line.name = "edge_line";
        line.visible = showWire;
        
        fileGroup.add(line);
        allEdgesMap[edge.id] = { line: line, length: edge.length };
    });

    modelGroup.add(fileGroup);
    autoFitCamera();
}

function autoFitCamera() {
    if (modelGroup.children.length === 0) return;
    const box = new THREE.Box3().setFromObject(modelGroup);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    
    controls.target.copy(center);
    const maxDim = Math.max(size.x, size.y, size.z);
    
    camera.position.set(center.x + maxDim * 1.5, center.y + maxDim * 1.5, center.z + maxDim * 1.5);
    controls.update();
}

function getMouseGroup(e) {
    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
}

// Xử lý di chuột quét mục tiêu
window.addEventListener('mousemove', (e) => {
    getMouseGroup(e);

    if (currentMode === 'select') {
        // Chỉ rà chuột bắt các đối tượng là đường biên
        const activeLines = [];
        modelGroup.traverse((child) => {
            if (child.name === "edge_line" && child.visible) activeLines.push(child);
        });

        const intersects = raycaster.intersectObjects(activeLines);
        if (intersects.length > 0) {
            const hitLine = intersects[0].object;
            container.style.cursor = 'pointer';
            if (hoveredEdge && hoveredEdge !== hitLine && !selectedEdges.has(hoveredEdge.userData.id)) {
                hoveredEdge.material.color.setHex(0x475569);
            }
            hoveredEdge = hitLine;
            if (!selectedEdges.has(hitLine.userData.id)) {
                hitLine.material.color.setHex(0x10b981);
            }
            return;
        }
        container.style.cursor = 'default';
        if (hoveredEdge && !selectedEdges.has(hoveredEdge.userData.id)) {
            hoveredEdge.material.color.setHex(0x475569);
            hoveredEdge = null;
        }
    } else {
        // Chế độ di chuyển: Trỏ chuột đổi icon nếu nằm trên bất kỳ vùng phôi nào
        const intersects = raycaster.intersectObjects(modelGroup.children, true);
        container.style.cursor = intersects.length > 0 ? 'pointer' : 'default';
    }
});

// Xử lý sự kiện click chuột trái
window.addEventListener('click', (e) => {
    getMouseGroup(e);

    if (currentMode === 'select') {
        const activeLines = [];
        modelGroup.traverse((child) => {
            if (child.name === "edge_line" && child.visible) activeLines.push(child);
        });

        const intersects = raycaster.intersectObjects(activeLines);
        if (intersects.length > 0) {
            const hitLine = intersects[0].object;
            if (hitLine.userData && hitLine.userData.id) {
                toggleEdgeSelection(hitLine.userData.id);
            }
        }
    } else if (currentMode === 'move') {
        // Tìm kiếm gốc phôi để gán bộ định vị mũi tên
        const intersects = raycaster.intersectObjects(modelGroup.children, true);
        if (intersects.length > 0) {
            let obj = intersects[0].object;
            while (obj.parent && obj.parent !== modelGroup) {
                obj = obj.parent;
            }
            if (obj.parent === modelGroup) {
                transformControls.attach(obj);
            }
        }
    }
});

function toggleEdgeSelection(id) {
    const item = allEdgesMap[id];
    if (!item) return;

    if (selectedEdges.has(id)) {
        selectedEdges.delete(id);
        item.line.material.color.setHex(0x475569);
    } else {
        selectedEdges.add(id);
        item.line.material.color.setHex(0x4f46e5);
    }
    updateCalculation();
}

const speedInput = document.getElementById('speed-input');
speedInput.addEventListener('input', updateCalculation);

function updateCalculation() {
    const listContainer = document.getElementById('edge-list');
    listContainer.innerHTML = '';

    if (selectedEdges.size === 0) {
        listContainer.innerHTML = '<p class="text-sm text-slate-400 text-center py-8">Click vào các cạnh trên mô hình 3D để chọn biên dạng cắt...</p>';
        document.getElementById('total-length').innerText = "0.00 mm";
        document.getElementById('total-time').innerText = "0.00 phút";
        return;
    }

    let totalLength = 0;
    selectedEdges.forEach(id => {
        if (!allEdgesMap[id]) return;
        const len = allEdgesMap[id].length;
        totalLength += len;

        const div = document.createElement('div');
        div.className = "flex justify-between items-center bg-white px-3 py-2.5 rounded-xl border border-slate-200/70 shadow-sm text-sm border-l-4 border-l-indigo-500";
        div.innerHTML = `
            <span class="font-mono text-xs text-slate-400 font-medium">${id}</span>
            <span class="font-semibold text-slate-700">${len.toFixed(2)} mm</span>
        `;
        listContainer.appendChild(div);
    });

    const speed_m_min = parseFloat(speedInput.value) || 1.0;
    const total_length_m = totalLength / 1000.0; 
    const totalTimeMinutes = total_length_m / speed_m_min;

    document.getElementById('total-length').innerText = totalLength.toFixed(2) + " mm";
    document.getElementById('total-time').innerText = totalTimeMinutes.toFixed(2) + " phút";
}

// --- ĐIỀU HƯỚNG TÁC VỤ GIAO DIỆN MỚI ---
const btnSelect = document.getElementById('mode-select-btn');
const btnMove = document.getElementById('mode-move-btn');
const tipText = document.getElementById('mode-tip');

btnSelect.addEventListener('click', () => {
    currentMode = 'select';
    btnSelect.className = "bg-indigo-600 text-white px-3 py-2.5 rounded-lg text-xs font-medium border border-indigo-600 transition shadow-sm flex justify-center items-center gap-1";
    btnMove.className = "bg-white hover:bg-slate-100 text-slate-600 px-3 py-2.5 rounded-lg text-xs font-medium border border-slate-200 transition flex justify-center items-center gap-1";
    tipText.innerText = "Bấm chuột trái lên các cạnh phôi để nạp biên dạng cắt...";
    tipText.className = "text-indigo-600 font-medium";
    transformControls.detach(); // Ngắt mũi tên định vị khi thoát chế độ dời phôi
});

btnMove.addEventListener('click', () => {
    currentMode = 'move';
    btnMove.className = "bg-indigo-600 text-white px-3 py-2.5 rounded-lg text-xs font-medium border border-indigo-600 transition shadow-sm flex justify-center items-center gap-1";
    btnSelect.className = "bg-white hover:bg-slate-100 text-slate-600 px-3 py-2.5 rounded-lg text-xs font-medium border border-slate-200 transition flex justify-center items-center gap-1";
    tipText.innerText = "Click chọn phôi, sau đó dùng các mũi tên xanh/đỏ/vàng để kéo thả sắp xếp phôi.";
    tipText.className = "text-amber-600 font-medium";
});

// Logic ẩn hiện tầng Khối đặc (Solid)
document.getElementById('toggle-solid').addEventListener('change', (e) => {
    const visible = e.target.checked;
    modelGroup.traverse((child) => {
        if (child.name === "solid_mesh") child.visible = visible;
    });
});

// Logic ẩn hiện tầng Đường nét khung (Wireframe)
document.getElementById('toggle-wireframe').addEventListener('change', (e) => {
    const visible = e.target.checked;
    modelGroup.traverse((child) => {
        if (child.name === "edge_line") child.visible = visible;
    });
});

// Reset danh sách chọn cạnh
document.getElementById('clear-btn').addEventListener('click', () => {
    selectedEdges.forEach(id => {
        if (allEdgesMap[id]) allEdgesMap[id].line.material.color.setHex(0x475569);
    });
    selectedEdges.clear();
    updateCalculation();
});

// Dọn sạch toàn bộ không gian làm việc
document.getElementById('clear-canvas-btn').addEventListener('click', () => {
    transformControls.detach();
    while(modelGroup.children.length > 0){ 
        const obj = modelGroup.children[0];
        modelGroup.remove(obj); 
    }
    allEdgesMap = {};
    selectedEdges.clear();
    updateCalculation();
    document.getElementById('clear-canvas-btn').classList.add('hidden');
});

function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
});