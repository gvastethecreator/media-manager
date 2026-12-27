import {
	AIEngine,
	type AIGenerationParameters,
	type Automatic1111Metadata,
	type ComfyUIMetadata,
	type ParserResult,
	type SwarmUIMetadata,
} from "./metadata-origin.types";
export async function parseAutomatic1111Metadata(parametersText: string): Promise<ParserResult> {
	try {
		const lines = parametersText
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
		if (lines.length === 0) {
			return { detected: false, confidence: 0 };
		}
		let promptEndIndex = 0;
		let negativePromptStart = -1;
		for (let i = 0; i < lines.length; i++) {
			if (lines[i].startsWith("Negative prompt:")) {
				promptEndIndex = i;
				negativePromptStart = i;
				break;
			}
			if (lines[i].includes("Steps:") || lines[i].includes("Size:")) {
				promptEndIndex = i;
				break;
			}
		}
		const prompt = lines.slice(0, promptEndIndex).join(" ").trim();
		let negative_prompt = "";
		if (negativePromptStart !== -1) {
			const negLine = lines[negativePromptStart];
			negative_prompt = negLine.replace("Negative prompt:", "").trim();
		}
		let parametersLine = "";
		for (let i = lines.length - 1; i >= 0; i--) {
			if (lines[i].includes("Steps:") || lines[i].includes("Size:")) {
				parametersLine = lines[i];
				break;
			}
		}
		const params = parseA1111Parameters(parametersLine);
		const metadata: Automatic1111Metadata = {
			engine: AIEngine.AUTOMATIC1111,
			prompt,
			negative_prompt: negative_prompt || undefined,
			...params,
		};
		const confidence = calculateA1111Confidence(metadata);
		return {
			detected: confidence > 0.3,
			confidence,
			data: metadata,
		};
	} catch (error) {
		return {
			detected: false,
			confidence: 0,
			errors: [`Error parsing A1111: ${error}`],
		};
	}
}
function parseA1111Parameters(parametersLine: string): Partial<Automatic1111Metadata> {
	const params: Partial<Automatic1111Metadata> = {};
	if (!parametersLine) {
		return params;
	}
	const patterns = {
		steps: /Steps:\s*(\d+)/,
		cfg_scale: /CFG scale:\s*([\d.]+)/,
		sampler: /Sampler:\s*([^,\n]+?)(?:,|$)/,
		seed: /Seed:\s*(\d+)/,
		size: /Size:\s*(\d+)x(\d+)/,
		model: /Model:\s*([^,\n]+?)(?:,|$)/,
		clip_skip: /Clip skip:\s*(\d+)/,
		denoise: /Denoising strength:\s*([\d.]+)/,
		eta: /Eta:\s*([\d.]+)/,
		restore_faces: /Restore faces/,
		tiling: /Tiling/,
		hires_upscaler: /Hires upscaler:\s*([^,\n]+?)(?:,|$)/,
		hires_steps: /Hires steps:\s*(\d+)/,
		hires_denoising_strength: /Hires denoising strength:\s*([\d.]+)/,
		forge_attention: /Forge attention:\s*([^,\n]+?)(?:,|$)/,
		forge_memory: /Forge memory:\s*([^,\n]+?)(?:,|$)/,
	};
	for (const [key, pattern] of Object.entries(patterns)) {
		const match = parametersLine.match(pattern);
		if (match) {
			switch (key) {
				case "steps":
				case "clip_skip":
				case "hires_steps":
					(params as any)[key] = Number.parseInt(match[1], 10);
					break;
				case "cfg_scale":
				case "denoise":
				case "eta":
				case "hires_denoising_strength":
					(params as any)[key] = Number.parseFloat(match[1]);
					break;
				case "seed":
					params.seed = match[1];
					break;
				case "size":
					params.extra_params = {
						...params.extra_params,
						width: Number.parseInt(match[1], 10),
						height: Number.parseInt(match[2], 10),
					};
					break;
				case "restore_faces":
				case "tiling":
					(params as any)[key] = true;
					break;
				default:
					(params as any)[key] = match[1]?.trim();
					break;
			}
		}
	}
	return params;
}
function calculateA1111Confidence(metadata: Automatic1111Metadata): number {
	let confidence = 0;
	if (metadata.prompt) {
		confidence += 0.2;
	}
	if (metadata.steps) {
		confidence += 0.2;
	}
	if (metadata.cfg_scale) {
		confidence += 0.2;
	}
	if (metadata.sampler) {
		confidence += 0.15;
	}
	if (metadata.seed) {
		confidence += 0.1;
	}
	if (metadata.model) {
		confidence += 0.1;
	}
	if (metadata.restore_faces || metadata.tiling) {
		confidence += 0.1;
	}
	if (metadata.hires_upscaler) {
		confidence += 0.1;
	}
	if (metadata.forge_attention || metadata.forge_memory) {
		confidence += 0.15;
	}
	return Math.min(confidence, 1.0);
}
export async function parseComfyUIMetadata(workflowData: string | Record<string, unknown>): Promise<ParserResult> {
	try {
		let workflow: Record<string, unknown>;
		if (typeof workflowData === "string") {
			workflow = JSON.parse(workflowData);
		} else {
			workflow = workflowData;
		}
		const metadata: ComfyUIMetadata = {
			engine: AIEngine.COMFYUI,
			workflow: typeof workflowData === "string" ? workflowData : JSON.stringify(workflowData),
			workflow_json: workflow,
		};
		if (workflow.nodes && Array.isArray(workflow.nodes)) {
			const nodes = workflow.nodes;
			const textNodes = nodes.filter(
				(node: any) =>
					node.type === "CLIPTextEncode" || node.type === "TextInput" || node.outputs?.includes("CONDITIONING"),
			);
			if (textNodes.length > 0) {
				const firstText = textNodes[0];
				if (firstText.widgets_values?.[0]) {
					metadata.prompt = firstText.widgets_values[0];
				}
				if (textNodes.length > 1) {
					const secondText = textNodes[1];
					if (secondText.widgets_values?.[0]) {
						metadata.negative_prompt = secondText.widgets_values[0];
					}
				}
			}
			const samplerNode = nodes.find((node: any) => node.type === "KSampler" || node.type === "KSamplerAdvanced");
			if (samplerNode?.widgets_values) {
				const values = samplerNode.widgets_values;
				metadata.seed = values[0];
				metadata.steps = values[1];
				metadata.cfg_scale = values[2];
				metadata.sampler = values[3];
				metadata.scheduler = values[4];
			}
			const checkpointNode = nodes.find(
				(node: any) => node.type === "CheckpointLoaderSimple" || node.type === "CheckpointLoader",
			);
			if (checkpointNode?.widgets_values) {
				metadata.model = checkpointNode.widgets_values[0];
			}
		}
		const confidence = calculateComfyUIConfidence(metadata);
		return {
			detected: confidence > 0.3,
			confidence,
			data: metadata,
		};
	} catch (error) {
		return {
			detected: false,
			confidence: 0,
			errors: [`Error parsing ComfyUI: ${error}`],
		};
	}
}
function calculateComfyUIConfidence(metadata: ComfyUIMetadata): number {
	let confidence = 0;
	if (metadata.workflow) {
		confidence += 0.3;
	}
	if (metadata.workflow_json) {
		confidence += 0.2;
	}
	if (metadata.prompt) {
		confidence += 0.2;
	}
	if (metadata.steps) {
		confidence += 0.1;
	}
	if (metadata.cfg_scale) {
		confidence += 0.1;
	}
	if (metadata.sampler) {
		confidence += 0.1;
	}
	return Math.min(confidence, 1.0);
}
export async function parseSwarmUIMetadata(metadata: Record<string, unknown>): Promise<ParserResult> {
	try {
		const swarmMetadata: SwarmUIMetadata = {
			engine: AIEngine.SWARMUI,
		};
		const fieldMapping = {
			prompt: "prompt",
			negative_prompt: "negative_prompt",
			steps: "steps",
			cfg_scale: "cfg_scale",
			sampler: "sampler",
			seed: "seed",
			model: "model",
			generation_time: "generation_time",
			prep_time: "prep_time",
			aspect_ratio: "aspect_ratio",
			total_time: "total_time",
			gpu_memory: "gpu_memory",
			batch_size: "batch_size",
			batch_count: "batch_count",
		};
		for (const [sourceKey, targetKey] of Object.entries(fieldMapping)) {
			if (sourceKey in metadata) {
				(swarmMetadata as any)[targetKey] = metadata[sourceKey];
			}
		}
		const confidence = calculateSwarmUIConfidence(swarmMetadata);
		return {
			detected: confidence > 0.3,
			confidence,
			data: swarmMetadata,
		};
	} catch (error) {
		return {
			detected: false,
			confidence: 0,
			errors: [`Error parsing SwarmUI: ${error}`],
		};
	}
}
function calculateSwarmUIConfidence(metadata: SwarmUIMetadata): number {
	let confidence = 0;
	if (metadata.generation_time) {
		confidence += 0.3;
	}
	if (metadata.prep_time) {
		confidence += 0.2;
	}
	if (metadata.aspect_ratio) {
		confidence += 0.2;
	}
	if (metadata.prompt) {
		confidence += 0.15;
	}
	if (metadata.steps) {
		confidence += 0.1;
	}
	if (metadata.cfg_scale) {
		confidence += 0.05;
	}
	return Math.min(confidence, 1.0);
}
export async function extractCommonAIParameters(metadata: Record<string, unknown>): Promise<AIGenerationParameters> {
	const params: AIGenerationParameters = {};
	const commonFields = [
		"prompt",
		"negative_prompt",
		"steps",
		"cfg_scale",
		"cfg",
		"sampler",
		"scheduler",
		"seed",
		"model",
		"checkpoint",
		"width",
		"height",
		"denoise",
		"clip_skip",
		"eta",
	];
	for (const field of commonFields) {
		if (field in metadata) {
			(params as any)[field] = metadata[field];
		}
	}
	if (params.cfg && !params.cfg_scale) {
		params.cfg_scale = params.cfg;
	}
	return params;
}
