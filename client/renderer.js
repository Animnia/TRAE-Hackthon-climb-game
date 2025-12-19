const Matter = require('matter-js');
const axios = require('axios');
const { ipcRenderer } = require('electron');

// --- Module Aliases ---
const Engine = Matter.Engine,
    Render = Matter.Render,
    Runner = Matter.Runner,
    Bodies = Matter.Bodies,
    Composite = Matter.Composite,
    Events = Matter.Events,
    Vector = Matter.Vector,
    Body = Matter.Body,
    Constraint = Matter.Constraint,
    Mouse = Matter.Mouse,
    MouseConstraint = Matter.MouseConstraint,
    Bounds = Matter.Bounds,
    Vertices = Matter.Vertices,
    Query = Matter.Query;

// --- State ---
const state = {
    mode: 'editor', // 'editor' | 'play'
    camera: { x: 0, y: 0, zoom: 1 },
    selectedBody: null,
    assets: [
        { type: 'rectangle', name: 'Rectangle', icon: 'rect' },
        { type: 'circle', name: 'Circle', icon: 'circle' }
    ],
    player: null,
    interaction: {
        isDragging: false,
        isPanning: false,
        isSpaceDown: false,
        keys: { w: false, a: false, s: false, d: false, arrowLeft: false, arrowRight: false, arrowUp: false, space: false }, // WASD State
        mode: 'none', // 'move', 'rotate', 'scale', 'pan'
        startPos: { x: 0, y: 0 }, // Mouse startBodyPos: { x: 0, y: 0 }, // Body start
        startAngle: 0,
        startScale: 1,
        activeHandle: null // 'rotate', 'nw', 'ne', 'sw', 'se'
    }
};

// --- Physics Setup ---
const engine = Engine.create();
const world = engine.world;
const render = Render.create({
    element: document.getElementById('canvas-container'),
    engine: engine,
    options: {
        width: window.innerWidth,
        height: window.innerHeight,
        wireframes: false,
        background: '#1a1a1a',
        hasBounds: true,
        showAngleIndicator: false
    }
});

// --- UI Elements ---
const ui = {
    sidebarLeft: document.getElementById('sidebar-left'),
    sidebarRight: document.getElementById('sidebar-right'),
    propsPanel: document.getElementById('properties-panel'),
    hierarchyList: document.getElementById('object-list'),
    statusBar: document.getElementById('status-bar'),
    inputs: {
        name: document.getElementById('prop-name'),
        x: document.getElementById('prop-x'),
        y: document.getElementById('prop-y'),
        angle: document.getElementById('prop-angle'),
        scale: document.getElementById('prop-scale'),
        isStatic: document.getElementById('prop-static'),
        isSensor: document.getElementById('prop-sensor'),
        hammerLen: document.getElementById('prop-hammer-len'),
        playerSize: document.getElementById('prop-player-size'),
        playerType: document.getElementById('prop-player-type')
    },
    playerProps: document.getElementById('player-props'),
    winScreen: document.getElementById('win-screen'),
    btnBackEditor: document.getElementById('btn-back-editor'),
    ugcList: document.getElementById('ugc-list'),
    loading: document.getElementById('loading-overlay')
};

// --- Initialization ---
function init() {
    const runner = Runner.create();
    Runner.run(runner, engine);
    Render.run(render);

    // Initial Boundaries - Extended Ground
    const ground = Bodies.rectangle(0, 1000, 10000, 200, { 
        isStatic: true, 
        label: 'Ground',
        render: { fillStyle: '#222' } 
    });
    Composite.add(world, ground);

    // Mouse (Logic Only, we handle interaction manually)
    const mouse = Mouse.create(render.canvas);
    render.mouse = mouse; // Needed for some internal Matter.Render things

    setupEvents();
    setupUI();
    
    Events.on(engine, 'beforeUpdate', gameLoop);
    Events.on(render, 'afterRender', drawGizmos);
    Events.on(engine, 'collisionStart', handleCollisions);
    
    updateStatusBar();
    updateHierarchy();
}

// --- Game Loop ---
function gameLoop() {
    // 1. Player Update
    if (state.mode === 'play' && state.player) {
        if (state.player.type === 'hammer') {
            updateHammerPlayer();
        } else if (state.player.type === 'platformer') {
            updatePlatformerPlayer();
        }
        panCameraTo(state.player.body.position.x, state.player.body.position.y);
    }
    
    // 2. Editor Camera WASD
    if (state.mode === 'editor') {
        const speed = 10 / state.camera.zoom;
        if (state.interaction.keys.w) state.camera.y -= speed;
        if (state.interaction.keys.s) state.camera.y += speed;
        if (state.interaction.keys.a) state.camera.x -= speed;
        if (state.interaction.keys.d) state.camera.x += speed;
        
        if (state.interaction.keys.w || state.interaction.keys.s || state.interaction.keys.a || state.interaction.keys.d) {
            updateCamera();
            updateStatusBar();
        }
    }
}

function handleCollisions(event) {
    if (state.mode !== 'play') return;
    
    const pairs = event.pairs;
    for (let i = 0; i < pairs.length; i++) {
        const bodyA = pairs[i].bodyA;
        const bodyB = pairs[i].bodyB;
        
        if (checkWin(bodyA, bodyB)) {
            showWinScreen();
            break;
        }
    }
}

function checkWin(bodyA, bodyB) {
    const isPlayer = (b) => b.label === 'Player';
    const isGoal = (b) => b.label === 'Goal';
    
    return (isPlayer(bodyA) && isGoal(bodyB)) || (isPlayer(bodyB) && isGoal(bodyA));
}

function showWinScreen() {
    state.mode = 'win';
    ui.winScreen.classList.remove('hidden');
}

// --- Camera System ---
function updateCamera() {
    const width = render.canvas.width / state.camera.zoom;
    const height = render.canvas.height / state.camera.zoom;
    const viewCenter = { x: state.camera.x, y: state.camera.y };
    
    Render.lookAt(render, {
        min: { x: viewCenter.x - width / 2, y: viewCenter.y - height / 2 },
        max: { x: viewCenter.x + width / 2, y: viewCenter.y + height / 2 }
    });
}

function panCameraTo(x, y) {
    state.camera.x = x;
    state.camera.y = y;
    updateCamera();
}

function screenToWorld(x, y) {
    const width = render.canvas.width;
    const height = render.canvas.height;
    return {
        x: state.camera.x + (x - width / 2) / state.camera.zoom,
        y: state.camera.y + (y - height / 2) / state.camera.zoom
    };
}

// --- Player Controller ---
function createPlayer(x, y, props = {}) {
    const type = props.playerType || 'hammer';
    
    if (type === 'hammer') {
        createHammerPlayer(x, y, props);
    } else {
        createPlatformerPlayer(x, y, props);
    }
}

function createHammerPlayer(x, y, props) {
    const group = Body.nextGroup(true);
    const size = props.playerSize || 20;
    const hammerLen = props.hammerLen || 80;
    
    const playerBody = Bodies.circle(x, y, size, {
        collisionFilter: { group: group },
        friction: 0.8, density: 0.005,
        render: { fillStyle: '#f1c40f' },
        label: 'Player'
    });

    const handle = Bodies.rectangle(x, y - hammerLen/2, 10, hammerLen, {
        collisionFilter: { group: group }, density: 0.01,
        render: { fillStyle: '#95a5a6' }
    });
    
    const head = Bodies.rectangle(x, y - hammerLen, 60, 20, {
        collisionFilter: { group: group }, density: 0.05, friction: 1.0, // Increased density for heft
        render: { fillStyle: '#7f8c8d' }, chamfer: { radius: 5 }
    });

    const hammerBody = Body.create({
        parts: [handle, head],
        collisionFilter: { group: group }
    });

    const constraint = Constraint.create({
        bodyA: playerBody, bodyB: hammerBody,
        pointA: { x: 0, y: 0 }, pointB: { x: 0, y: hammerLen/2 },
        stiffness: 1, length: 0, render: { visible: false }
    });

    const playerComposite = Composite.create();
    Composite.add(playerComposite, [playerBody, hammerBody, constraint]);
    Composite.add(world, playerComposite);

    state.player = { 
        type: 'hammer',
        composite: playerComposite, 
        body: playerBody, 
        hammer: hammerBody, 
        constraint: constraint 
    };
}

function createPlatformerPlayer(x, y, props) {
    const size = props.playerSize || 20;
    
    const playerBody = Bodies.rectangle(x, y, size, size * 2, {
        friction: 0.0, // No friction on sides to prevent sticking
        frictionAir: 0.05,
        inertia: Infinity, // Prevent rotation
        render: { fillStyle: '#3498db' },
        label: 'Player'
    });
    
    // Foot sensor for ground check
    // Actually we can just raycast in update
    
    Composite.add(world, playerBody);
    
    state.player = {
        type: 'platformer',
        composite: playerBody, // Just the body (or composite if we add more parts)
        body: playerBody
    };
}

function updateHammerPlayer() {
    if (!state.player) return;
    const mousePos = screenToWorld(render.mouse.position.x, render.mouse.position.y);
    const pivot = state.player.body.position;
    
    // Calculate angle from player to mouse
    const angle = Math.atan2(mousePos.y - pivot.y, mousePos.x - pivot.x) + Math.PI / 2;
    
    // Calculate angle difference
    let angleDiff = angle - state.player.hammer.angle;
    while (angleDiff > Math.PI) angleDiff -= 2 * Math.PI;
    while (angleDiff < -Math.PI) angleDiff += 2 * Math.PI;

    // Apply stronger angular velocity for snappier control
    // Also consider distance? No, Getting Over It is pure angle usually.
    // Try higher multiplier (was 0.2)
    Body.setAngularVelocity(state.player.hammer, angleDiff * 0.5);
    
    // Optional: Add some force to move hammer towards mouse if it's stuck? 
    // No, that breaks physics. Just stronger torque.
}

function updatePlatformerPlayer() {
    if (!state.player) return;
    const body = state.player.body;
    const speed = 5;
    const jumpForce = 0.035; // Tuned for standard gravity
    
    // Horizontal Movement
    if (state.interaction.keys.arrowLeft) {
        Body.setVelocity(body, { x: -speed, y: body.velocity.y });
    } else if (state.interaction.keys.arrowRight) {
        Body.setVelocity(body, { x: speed, y: body.velocity.y });
    }
    
    // Jump (Simple ground check: velocity y is near 0)
    // Better: Raycast down
    if (state.interaction.keys.space) {
        // Debounce jump or check grounded
        // Simple grounded check: Check collisions directly below
        const start = body.position;
        const end = { x: start.x, y: start.y + (body.bounds.max.y - body.bounds.min.y)/2 + 5 };
        const collisions = Query.ray(Composite.allBodies(world).filter(b => b !== body && !b.isSensor), start, end);
        
        if (collisions.length > 0 && Math.abs(body.velocity.y) < 0.5) {
             Body.applyForce(body, body.position, { x: 0, y: -jumpForce });
        }
    }
}

// --- Gizmos & Rendering ---
function worldToScreen(x, y) {
    const width = render.canvas.width;
    const height = render.canvas.height;
    return {
        x: (x - state.camera.x) * state.camera.zoom + width / 2,
        y: (y - state.camera.y) * state.camera.zoom + height / 2
    };
}

function drawGizmos() {
    if (state.mode !== 'editor' || !state.selectedBody) return;
    
    const ctx = render.context;
    const body = state.selectedBody;
    const bounds = body.bounds;
    
    // We are usually in Screen Space when using Render.context directly in afterRender
    // UNLESS Matter.Render.lookAt has applied a transform that persists.
    // Matter.Render resets transform at the start of its render loop, 
    // but typically afterRender is called after everything is drawn.
    // Matter.js Render.lookAt sets bounds but doesn't necessarily leave the context transformed for custom drawing.
    // Let's assume we need to map World -> Screen manually for custom drawing on top.
    
    const min = worldToScreen(bounds.min.x, bounds.min.y);
    const max = worldToScreen(bounds.max.x, bounds.max.y);
    
    const width = max.x - min.x;
    const height = max.y - min.y;

    // 1. Selection Box
    ctx.beginPath();
    ctx.lineWidth = 2; // Constant width in screen pixels
    ctx.strokeStyle = '#00a8ff';
    ctx.rect(min.x, min.y, width, height);
    ctx.stroke();
    
    // 2. Rotate Handle (Top Center)
    const topCenterX = min.x + width / 2;
    const topCenterY = min.y;
    const handlePosY = topCenterY - 30; // 30px above in screen space
    
    ctx.beginPath();
    ctx.moveTo(topCenterX, topCenterY);
    ctx.lineTo(topCenterX, handlePosY);
    ctx.strokeStyle = '#00a8ff';
    ctx.stroke();
    
    ctx.beginPath();
    ctx.arc(topCenterX, handlePosY, 6, 0, 2 * Math.PI);
    ctx.fillStyle = '#00a8ff';
    ctx.fill();

    // 3. Scale Handles (Corners)
    const corners = [
        { x: min.x, y: min.y }, // nw
        { x: max.x, y: min.y }, // ne
        { x: max.x, y: max.y }, // se
        { x: min.x, y: max.y }  // sw
    ];
    
    const handleSize = 8;
    
    corners.forEach(c => {
        ctx.fillStyle = '#00a8ff';
        ctx.fillRect(c.x - handleSize/2, c.y - handleSize/2, handleSize, handleSize);
    });
}

function getHandleAt(worldPos) {
    if (!state.selectedBody) return null;
    const body = state.selectedBody;
    const bounds = body.bounds;
    const hitRadius = 10 / state.camera.zoom;
    
    // Rotate Handle
    const topCenter = { x: (bounds.min.x + bounds.max.x)/2, y: bounds.min.y };
    const rotatePos = { x: topCenter.x, y: topCenter.y - 30 / state.camera.zoom };
    if (Vector.magnitude(Vector.sub(worldPos, rotatePos)) < hitRadius) return 'rotate';
    
    // Scale Handles
    const corners = [
        { x: bounds.min.x, y: bounds.min.y, type: 'nw' },
        { x: bounds.max.x, y: bounds.min.y, type: 'ne' },
        { x: bounds.max.x, y: bounds.max.y, type: 'se' },
        { x: bounds.min.x, y: bounds.max.y, type: 'sw' }
    ];
    
    for (let c of corners) {
        if (Vector.magnitude(Vector.sub(worldPos, c)) < hitRadius) return c.type;
    }
    
    return null;
}

// --- Event Handlers ---
function setupEvents() {
    const canvas = render.canvas;

    canvas.addEventListener('mousedown', (e) => {
        const mousePos = { x: e.clientX, y: e.clientY };
        const worldPos = screenToWorld(mousePos.x, mousePos.y);
        
        // 1. Pan (Middle Click or Space+Left)
        if (e.button === 1 || (e.button === 0 && state.interaction.isSpaceDown)) {
            state.interaction.mode = 'pan';
            state.interaction.isPanning = true;
            state.interaction.startPos = mousePos;
            e.preventDefault();
            return;
        }

        // 2. Editor Interaction (Left Click)
        if (e.button === 0 && state.mode === 'editor') {
            // Check Gizmo Handles first
            const handle = getHandleAt(worldPos);
            if (handle) {
                state.interaction.mode = handle === 'rotate' ? 'rotate' : 'scale';
                state.interaction.activeHandle = handle;
                state.interaction.startPos = worldPos;
                state.interaction.isDragging = true;
                if (state.selectedBody) {
                    state.interaction.startAngle = state.selectedBody.angle;
                    state.interaction.startScale = state.selectedBody.customScale || 1;
                    state.interaction.startBodyPos = { ...state.selectedBody.position };
                }
                return;
            }

            // Check Body Selection
            const bodies = Composite.allBodies(world).filter(b => b.label !== 'Ground' && b.label !== 'Player');
            const hit = Query.point(bodies, worldPos)[0];
            
            if (hit) {
                selectObject(hit);
                state.interaction.mode = 'move';
                state.interaction.isDragging = true;
                state.interaction.startPos = worldPos;
                state.interaction.startBodyPos = { ...hit.position };
            } else {
                deselectObject();
            }
        }
    });

    window.addEventListener('mousemove', (e) => {
        const mousePos = { x: e.clientX, y: e.clientY };
        const worldPos = screenToWorld(mousePos.x, mousePos.y);
        
        if (state.interaction.isPanning) {
            const dx = (mousePos.x - state.interaction.startPos.x) / state.camera.zoom;
            const dy = (mousePos.y - state.interaction.startPos.y) / state.camera.zoom;
            state.camera.x -= dx;
            state.camera.y -= dy;
            updateCamera();
            state.interaction.startPos = mousePos;
            updateStatusBar();
        }

        if (state.interaction.isDragging && state.selectedBody) {
            const body = state.selectedBody;
            
            if (state.interaction.mode === 'move') {
                const dx = worldPos.x - state.interaction.startPos.x;
                const dy = worldPos.y - state.interaction.startPos.y;
                Body.setPosition(body, {
                    x: state.interaction.startBodyPos.x + dx,
                    y: state.interaction.startBodyPos.y + dy
                });
                updateSelectedFromUI(true); // Sync UI
            } else if (state.interaction.mode === 'rotate') {
                const center = body.position;
                const startAngle = Math.atan2(state.interaction.startPos.y - center.y, state.interaction.startPos.x - center.x);
                const currentAngle = Math.atan2(worldPos.y - center.y, worldPos.x - center.x);
                Body.setAngle(body, state.interaction.startAngle + (currentAngle - startAngle));
                updateSelectedFromUI(true);
            } else if (state.interaction.mode === 'scale') {
                // Simple uniform scale based on distance from center
                const center = body.position;
                const startDist = Vector.magnitude(Vector.sub(state.interaction.startPos, center));
                const currentDist = Vector.magnitude(Vector.sub(worldPos, center));
                const ratio = currentDist / startDist;
                
                // Matter.js scaling is cumulative, so we need to be careful.
                // Reset to 1 then scale? No, Body.scale multiplies.
                // We stored startScale.
                // Actually easier: Undo previous scale frame-by-frame? No.
                // Strategy: Calculate target total scale, revert to 1, then apply target.
                
                // To do this robustly in Matter.js without deforming:
                // 1. Calculate new absolute scale
                const newScale = state.interaction.startScale * ratio;
                
                // 2. Revert current scale to 1 (using stored customScale)
                const currentScale = body.customScale || 1;
                const revertFactor = 1 / currentScale;
                Body.scale(body, revertFactor, revertFactor);
                
                // 3. Apply new scale
                Body.scale(body, newScale, newScale);
                body.customScale = newScale;
                
                // 4. Update Sprite
                if (body.render.sprite) {
                     body.render.sprite.xScale = newScale;
                     body.render.sprite.yScale = newScale;
                }
                updateSelectedFromUI(true);
            }
        }
    });

    window.addEventListener('mouseup', () => {
        state.interaction.isDragging = false;
        state.interaction.isPanning = false;
        state.interaction.mode = 'none';
    });

    // Zoom
    canvas.addEventListener('wheel', (e) => {
        const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
        state.camera.zoom = Math.max(0.1, Math.min(5, state.camera.zoom * zoomFactor));
        updateCamera();
        updateStatusBar();
    });
    
    // Drag & Drop
    canvas.addEventListener('dragover', e => e.preventDefault());
    canvas.addEventListener('drop', (e) => {
        e.preventDefault();
        if (state.mode !== 'editor') return;
        const type = e.dataTransfer.getData('type');
        const assetId = e.dataTransfer.getData('assetId');
        const rect = canvas.getBoundingClientRect();
        const worldPos = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        spawnObject(type, worldPos.x, worldPos.y, assetId);
    });

    // Keyboard
    window.addEventListener('keydown', (e) => {
        if (e.code === 'Space') state.interaction.isSpaceDown = true;
        
        // WASD
        if (state.mode === 'editor') {
            if (e.key === 'w' || e.key === 'W') state.interaction.keys.w = true;
            if (e.key === 'a' || e.key === 'A') state.interaction.keys.a = true;
            if (e.key === 's' || e.key === 'S') state.interaction.keys.s = true;
            if (e.key === 'd' || e.key === 'D') state.interaction.keys.d = true;

            if (e.key === 'Delete') deleteSelected();
            if ((e.ctrlKey || e.metaKey) && e.key === 'd') {
                e.preventDefault();
                copySelected();
            }
        }
    });

    window.addEventListener('keyup', (e) => {
        if (e.code === 'Space') state.interaction.isSpaceDown = false;
        
        // WASD
        if (e.key === 'w' || e.key === 'W') state.interaction.keys.w = false;
        if (e.key === 'a' || e.key === 'A') state.interaction.keys.a = false;
        if (e.key === 's' || e.key === 'S') state.interaction.keys.s = false;
        if (e.key === 'd' || e.key === 'D') state.interaction.keys.d = false;
    });
}

// --- Object Management ---
function spawnObject(type, x, y, assetId, props = {}) {
    let body;
    const commonProps = { 
        isStatic: props.isStatic !== undefined ? props.isStatic : true,
        angle: props.angle || 0,
        label: props.name || (type === 'ugc' ? 'Custom Object' : (type === 'rectangle' ? 'Box' : 'Circle')),
        customScale: props.scale || 1
    };
    
    if (type === 'rectangle') {
        body = Bodies.rectangle(x, y, 100, 100, { 
            ...commonProps,
            render: { fillStyle: '#3498db' }
        });
    } else if (type === 'circle') {
        body = Bodies.circle(x, y, 50, { 
            ...commonProps,
            render: { fillStyle: '#e74c3c' }
        });
    } else if (type === 'player-start') {
        body = Bodies.circle(x, y, 20, {
            ...commonProps,
            isStatic: true,
            isSensor: true, // Don't collide in editor
            label: 'Player Start',
            render: { fillStyle: '#f1c40f', opacity: 0.5 }
        });
    } else if (type === 'goal') {
        body = Bodies.rectangle(x, y, 80, 80, {
            ...commonProps,
            isStatic: true,
            isSensor: true,
            label: 'Goal',
            render: { fillStyle: '#2ecc71' }
        });
    } else if (type === 'ugc') {
        const asset = state.assets.find(a => a.id === assetId);
        if (asset) {
            body = Bodies.fromVertices(x, y, [asset.vertices], {
                ...commonProps,
                render: {
                    sprite: { texture: asset.url, xScale: 1, yScale: 1 }
                }
            }, true);
            body.assetId = assetId; // Store for saving/copying
        }
    }

    if (body) {
        if (props.scale && props.scale !== 1) {
            Body.scale(body, props.scale, props.scale);
            if (body.render.sprite) {
                body.render.sprite.xScale = props.scale;
                body.render.sprite.yScale = props.scale;
            }
        }
        
        body.gameType = type; // Store type
        if (type === 'player-start') {
            body.playerProps = {
                hammerLen: props.hammerLen || 80,
                playerSize: props.playerSize || 20,
                playerType: props.playerType || 'hammer'
            };
        }
        
        Composite.add(world, body);
        selectObject(body);
        updateHierarchy();
        updateStatusBar();
    }
}

function selectObject(body) {
    if (body.label === 'Ground' || body.label === 'Player') return;
    state.selectedBody = body;
    ui.propsPanel.classList.remove('hidden');
    updateUIFromBody(body);
    updateHierarchySelection(body.id);
}

function deselectObject() {
    state.selectedBody = null;
    ui.propsPanel.classList.add('hidden');
    updateHierarchySelection(null);
}

function updateUIFromBody(body) {
    ui.inputs.name.value = body.label;
    ui.inputs.x.value = Math.round(body.position.x);
    ui.inputs.y.value = Math.round(body.position.y);
    ui.inputs.angle.value = Math.round(body.angle * (180/Math.PI));
    ui.inputs.scale.value = (body.customScale || 1).toFixed(2);
    ui.inputs.isStatic.checked = body.isStatic;
    ui.inputs.isSensor.checked = body.isSensor;
    
    // Player Props
    if (body.gameType === 'player-start') {
        ui.playerProps.classList.remove('hidden');
        ui.inputs.hammerLen.value = body.playerProps?.hammerLen || 80;
        ui.inputs.playerSize.value = body.playerProps?.playerSize || 20;
        ui.inputs.playerType.value = body.playerProps?.playerType || 'hammer';
    } else {
        ui.playerProps.classList.add('hidden');
    }
}

function updateSelectedFromUI(skipBodyUpdate = false) {
    if (!state.selectedBody) return;
    const body = state.selectedBody;
    
    // Update UI fields if we dragged
    if (skipBodyUpdate) {
        updateUIFromBody(body);
        return;
    }

    // Apply UI changes to Body
    body.label = ui.inputs.name.value;
    Body.setPosition(body, { x: parseFloat(ui.inputs.x.value), y: parseFloat(ui.inputs.y.value) });
    Body.setAngle(body, parseFloat(ui.inputs.angle.value) * (Math.PI/180));
    Body.setStatic(body, ui.inputs.isStatic.checked);
    body.isSensor = ui.inputs.isSensor.checked;
    
    if (body.gameType === 'player-start') {
        body.playerProps = {
            hammerLen: parseFloat(ui.inputs.hammerLen.value),
            playerSize: parseFloat(ui.inputs.playerSize.value)
        };
    }
    
    const newScale = parseFloat(ui.inputs.scale.value);
    const currentScale = body.customScale || 1;
    const factor = newScale / currentScale;
    if (factor !== 1) {
        Body.scale(body, factor, factor);
        body.customScale = newScale;
        if (body.render.sprite) {
            body.render.sprite.xScale = newScale;
            body.render.sprite.yScale = newScale;
        }
    }
    updateHierarchy(); // Name change
}

function copySelected() {
    if (!state.selectedBody) return;
    const b = state.selectedBody;
    spawnObject(b.gameType, b.position.x + 20, b.position.y + 20, b.assetId, {
        name: b.label + ' (Copy)',
        angle: b.angle,
        isStatic: b.isStatic,
        scale: b.customScale
    });
}

function deleteSelected() {
    if (state.selectedBody) {
        Composite.remove(world, state.selectedBody);
        deselectObject();
        updateHierarchy();
        updateStatusBar();
    }
}

// --- Hierarchy Panel ---
function updateHierarchy() {
    ui.hierarchyList.innerHTML = '';
    const bodies = Composite.allBodies(world).filter(b => b.label !== 'Ground' && b.label !== 'Player');
    
    bodies.forEach(b => {
        const div = document.createElement('div');
        div.className = 'object-item';
        if (state.selectedBody && b.id === state.selectedBody.id) div.classList.add('selected');
        div.dataset.id = b.id;
        
        // Icon
        let icon = 'fa-cube';
        if (b.gameType === 'circle') icon = 'fa-circle';
        if (b.gameType === 'ugc') icon = 'fa-image';
        
        div.innerHTML = `<i class="fas ${icon}"></i> ${b.label}`;
        
        div.addEventListener('click', () => {
            selectObject(b);
            panCameraTo(b.position.x, b.position.y);
        });
        
        ui.hierarchyList.appendChild(div);
    });
}

function updateHierarchySelection(id) {
    const items = ui.hierarchyList.querySelectorAll('.object-item');
    items.forEach(el => {
        if (parseInt(el.dataset.id) === id) el.classList.add('selected');
        else el.classList.remove('selected');
    });
}

// --- UGC Handler ---
async function handleUGCUpload(e) {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    ui.loading.classList.remove('hidden');

    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const formData = new FormData();
        formData.append('file', file);

        try {
            const response = await axios.post('http://localhost:5000/upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });

            const data = response.data;
            if (data.vertices) {
                const asset = {
                    id: 'ugc_' + Date.now() + '_' + i,
                    type: 'ugc',
                    name: file.name,
                    url: data.url,
                    vertices: data.vertices
                };
                state.assets.push(asset);
                addAssetToSidebar(asset);
            } else if (data.objects) {
                data.objects.forEach(obj => {
                    spawnObject(obj.type, obj.position.x, obj.position.y, obj.assetId, {
                        name: obj.label,
                        angle: obj.angle,
                        scale: obj.scale,
                        isStatic: obj.isStatic,
                        hammerLen: obj.playerProps?.hammerLen,
                        playerSize: obj.playerProps?.playerSize,
                        playerType: obj.playerProps?.playerType
                    });
                });
            }
        } catch (error) {
            console.error('Error uploading ' + file.name, error);
        }
    }

    ui.loading.classList.add('hidden');
    e.target.value = '';
}

function addAssetToSidebar(asset) {
    const div = document.createElement('div');
    div.className = 'asset-item';
    div.draggable = true;
    div.dataset.type = 'ugc';
    div.dataset.assetId = asset.id;
    div.innerHTML = `
        <div class="shape-preview img" style="background-image: url('${asset.url}')"></div>
        <span style="font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; width: 120px;">${asset.name}</span>
    `;
    div.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('type', 'ugc');
        e.dataTransfer.setData('assetId', asset.id);
    });
    ui.ugcList.appendChild(div);
}

// --- Setup UI Listeners ---
function setupUI() {
    document.getElementById('btn-mode').addEventListener('click', toggleMode);
    document.getElementById('btn-clear').addEventListener('click', clearLevel);
    document.getElementById('btn-reset-view').addEventListener('click', () => panCameraTo(0, 0));
    
    // Props
    Object.keys(ui.inputs).forEach(key => {
        ui.inputs[key].addEventListener('change', () => updateSelectedFromUI(false));
    });
    
    // Header Actions
    document.getElementById('btn-copy').addEventListener('click', copySelected);
    document.getElementById('btn-delete').addEventListener('click', deleteSelected);

    // Sidebar Assets
    const items = document.querySelectorAll('.asset-item');
    items.forEach(item => {
        item.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('type', item.dataset.type);
            if (item.dataset.assetId) e.dataTransfer.setData('assetId', item.dataset.assetId);
        });
    });
    
    // Win Screen
    ui.btnBackEditor.addEventListener('click', toggleMode);

    const btnUpload = document.getElementById('btn-upload-ugc');
    const inputUpload = document.getElementById('ugc-upload');
    btnUpload.addEventListener('click', () => inputUpload.click());
    inputUpload.addEventListener('change', handleUGCUpload);
}

function toggleMode() {
    const btn = document.getElementById('btn-mode');
    if (state.mode === 'editor') {
        state.mode = 'play';
        btn.innerHTML = '<i class="fas fa-edit"></i> Edit';
        deselectObject();
        
        // Find Player Start
        const startObj = Composite.allBodies(world).find(b => b.gameType === 'player-start');
        const startX = startObj ? startObj.position.x : state.camera.x;
        const startY = startObj ? startObj.position.y : state.camera.y - 100;
        const props = startObj ? startObj.playerProps : {};
        
        createPlayer(startX, startY, props);
    } else {
        state.mode = 'editor';
        ui.winScreen.classList.add('hidden'); // Hide win screen
        btn.innerHTML = '<i class="fas fa-play"></i> Play';
        if (state.player) {
            Composite.remove(world, state.player.composite);
            state.player = null;
        }
    }
    updateStatusBar();
}

function clearLevel() {
    Composite.clear(world, false);
    // Re-add ground
    const ground = Bodies.rectangle(0, 1000, 10000, 200, { isStatic: true, label: 'Ground', render: { fillStyle: '#222' } });
    Composite.add(world, ground);
    
    state.selectedBody = null;
    state.player = null;
    updateHierarchy();
}

function updateStatusBar() {
    const objCount = Composite.allBodies(world).filter(b => b.label !== 'Ground').length;
    ui.statusBar.textContent = `State: ${state.mode.toUpperCase()} | Objects: ${objCount} | Cam: ${Math.round(state.camera.x)},${Math.round(state.camera.y)} | Zoom: ${state.camera.zoom.toFixed(1)}x`;
}

// Start
init();
