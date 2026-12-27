import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { fileUrl, type Item } from "../data";
let renderer: THREE.WebGLRenderer;
async function model(it: Item) {
	const ext = it.name.split(".").pop()!.toLowerCase();
	const bytes = await (await fetch(fileUrl(it))).arrayBuffer();
	const manager = new THREE.LoadingManager();
	manager.setURLModifier((url) => {
		if (!/^(data|blob):/.test(url)) throw Error();
		return url;
	});
	let object: THREE.Object3D;
	if (ext === "obj") object = new OBJLoader().parse(new TextDecoder().decode(bytes));
	else if (ext === "stl") object = new THREE.Mesh(new STLLoader().parse(bytes), new THREE.MeshStandardMaterial());
	else if (ext === "glb" || ext === "gltf") object = (await new GLTFLoader(manager).parseAsync(bytes, "")).scene;
	else throw Error();
	const box = new THREE.Box3().setFromObject(object);
	if (box.isEmpty()) throw Error();
	const size = box.getSize(new THREE.Vector3());
	object.position.sub(box.getCenter(new THREE.Vector3()));
	const group = new THREE.Group();
	group.add(object);
	group.scale.setScalar(2.4 / Math.max(size.x, size.y, size.z));
	const scene = new THREE.Scene();
	const light = new THREE.DirectionalLight(0xfff2df, 2.8);
	light.position.set(3, 6, 4);
	scene.add(group, light, new THREE.HemisphereLight(0xfffafa, 0x807979, 2));
	const camera = new THREE.PerspectiveCamera(38, 0.8, 0.01, 100);
	camera.position.z = 5;
	renderer ??= new THREE.WebGLRenderer({ antialias: true, alpha: true });
	return {
		draw(canvas: OffscreenCanvas | HTMLCanvasElement, yaw = 0.6, pitch = 0.32) {
			group.rotation.set(pitch, yaw, 0);
			renderer.setSize(canvas.width, canvas.height, false);
			renderer.render(scene, camera);
			const context = canvas.getContext("2d") as CanvasRenderingContext2D;
			context.clearRect(0, 0, canvas.width, canvas.height);
			context.drawImage(renderer.domElement, 0, 0);
		},
		dispose() {
			object.traverse((o) => {
				if (o instanceof THREE.Mesh) {
					o.geometry.dispose();
					for (const m of [o.material].flat()) {
						for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
						m.dispose();
					}
				}
			});
		},
	};
}
let queue = Promise.resolve();
export function preview(it: Item, canvas: OffscreenCanvas) {
	const next = queue.then(async () => {
		const m = await model(it);
		try {
			m.draw(canvas);
		} finally {
			m.dispose();
		}
	});
	queue = next.catch(() => {});
	return next;
}
export default function Model({ it }: { it: Item }) {
	const ref = useRef<HTMLCanvasElement>(null);
	const [failed, fail] = useState(false);
	useEffect(() => {
		let closed = false,
			m: Awaited<ReturnType<typeof model>> | undefined;
		const canvas = ref.current!;
		let yaw = 0.6,
			pitch = 0.32;
		function move(x: number, y: number) {
			yaw += x;
			pitch = Math.min(1.5, Math.max(-1.5, pitch + y));
			m?.draw(canvas, yaw, pitch);
		}
		model(it)
			.then((result) => {
				if (closed) return result.dispose();
				m = result;
				move(0, 0);
			})
			.catch(() => fail(true));
		canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
		canvas.onpointermove = (e) => {
			if (canvas.hasPointerCapture(e.pointerId)) move(e.movementX * 0.011, e.movementY * 0.008);
		};
		canvas.onkeydown = (e) =>
			move(
				e.key === "ArrowRight" ? 0.2 : e.key === "ArrowLeft" ? -0.2 : 0,
				e.key === "ArrowDown" ? 0.2 : e.key === "ArrowUp" ? -0.2 : 0,
			);
		return () => {
			closed = true;
			m?.dispose();
		};
	}, [it]);
	return failed ? (
		<p>This browser can’t display this model</p>
	) : (
		<canvas ref={ref} tabIndex={0} title="Drag to turn it" width={960} height={1200} />
	);
}
