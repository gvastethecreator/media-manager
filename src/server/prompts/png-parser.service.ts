function readPngChunks(buffer: Buffer): Array<{ type: string; data: Buffer }> {
	const chunks: Array<{ type: string; data: Buffer }> = [];
	try {
		const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
			return chunks;
		}
		let offset = 8;
		while (offset + 8 <= buffer.length) {
			const length = buffer.readUInt32BE(offset);
			offset += 4;
			const type = buffer.subarray(offset, offset + 4).toString("ascii");
			offset += 4;
			if (length < 0 || offset + length + 4 > buffer.length) {
				break;
			}
			const data = buffer.subarray(offset, offset + length);
			offset += length;
			offset += 4;
			chunks.push({ type, data });
			if (type === "IEND") {
				break;
			}
		}
	} catch {
		return chunks;
	}
	return chunks;
}
import { AIEngine, type AIGenerationParameters } from "./metadata-origin.types";
interface PngTextChunk {
	keyword: string;
	language?: string;
	text: string;
	translatedKeyword?: string;
	type: "tEXt" | "zTXt" | "iTXt";
}
interface PngChunksResult {
	textChunks: PngTextChunk[];
}
const AI_KEYWORDS = {
	parameters: ["parameters", "Parameters"],
	workflow: ["workflow", "Workflow", "prompt"],
	swarmui: ["sui_image_params", "swarmui"],
	midjourney: ["Description", "description", "Comment"],
	general: ["prompt", "Prompt", "generation_data", "ai_data"],
};
export async function extractPngTextChunks(buffer: Buffer): Promise<PngChunksResult> {
	const textChunks: PngTextChunk[] = [];
	for (const chunk of readPngChunks(buffer)) {
		const text = parseTextChunk(chunk);
		if (text) textChunks.push(text);
	}
	return { textChunks };
}
function parseTextChunk(chunk: any): PngTextChunk | null {
	try {
		if (chunk.type === "tEXt") {
			const data = chunk.data.toString("latin1");
			const nullIndex = data.indexOf("\0");
			if (nullIndex === -1) {
				return null;
			}
			return {
				type: "tEXt",
				keyword: data.substring(0, nullIndex),
				text: data.substring(nullIndex + 1),
			};
		}
		if (chunk.type === "zTXt") {
			const data = chunk.data;
			let offset = 0;
			const nullIndex = data.indexOf(0, offset);
			if (nullIndex === -1) {
				return null;
			}
			const keyword = data.subarray(offset, nullIndex).toString("latin1");
			offset = nullIndex + 1;
			if (data[offset] !== 0) return null;
			offset += 1;
			const compressedText = data.subarray(offset);
			const zlib = require("zlib");
			const decompressed = zlib.inflateSync(compressedText, { maxOutputLength: 8 * 1024 * 1024 });
			const text = decompressed.toString("utf8");
			return {
				type: "zTXt",
				keyword,
				text,
			};
		}
		if (chunk.type === "iTXt") {
			const data = chunk.data;
			let offset = 0;
			let nullIndex = data.indexOf(0, offset);
			if (nullIndex === -1) {
				return null;
			}
			const keyword = data.subarray(offset, nullIndex).toString("latin1");
			offset = nullIndex + 1;
			const compressionFlag = data[offset];
			offset += 1;
			if (data[offset] !== 0) return null;
			offset += 1;
			nullIndex = data.indexOf(0, offset);
			if (nullIndex === -1) {
				return null;
			}
			const language = data.subarray(offset, nullIndex).toString("latin1");
			offset = nullIndex + 1;
			nullIndex = data.indexOf(0, offset);
			if (nullIndex === -1) {
				return null;
			}
			const translatedKeyword = data.subarray(offset, nullIndex).toString("utf8");
			offset = nullIndex + 1;
			let text: string;
			if (compressionFlag === 1) {
				const zlib = require("zlib");
				const compressedText = data.subarray(offset);
				const decompressed = zlib.inflateSync(compressedText, { maxOutputLength: 8 * 1024 * 1024 });
				text = decompressed.toString("utf8");
			} else {
				text = data.subarray(offset).toString("utf8");
			}
			return {
				type: "iTXt",
				keyword,
				text,
				language: language || undefined,
				translatedKeyword: translatedKeyword || undefined,
			};
		}
		return null;
	} catch {
		return null;
	}
}
export async function extractAIMetadataFromChunks(textChunks: PngTextChunk[]): Promise<{
	aiMetadata: Partial<AIGenerationParameters> & Record<string, unknown>;
	detectedEngine: AIEngine | null;
	confidence: number;
}> {
	const aiMetadata: Partial<AIGenerationParameters> & Record<string, unknown> = {};
	let detectedEngine: AIEngine | null = null;
	let confidence = 0;
	for (const chunk of textChunks) {
		const keyword = chunk.keyword.toLowerCase();
		const text = chunk.text;
		if (AI_KEYWORDS.parameters.some((k) => k.toLowerCase() === keyword)) {
			const a1111Data = parseAutomatic1111Parameters(text);
			Object.assign(aiMetadata, a1111Data);
			detectedEngine = AIEngine.AUTOMATIC1111;
			confidence = Math.max(confidence, 0.9);
		} else if (AI_KEYWORDS.workflow.some((k) => k.toLowerCase() === keyword)) {
			const comfyData = parseComfyUIWorkflow(text);
			Object.assign(aiMetadata, comfyData);
			detectedEngine = AIEngine.COMFYUI;
			confidence = Math.max(confidence, 0.9);
		} else if (AI_KEYWORDS.swarmui.some((k) => k.toLowerCase() === keyword)) {
			const swarmData = parseSwarmUIParameters(text);
			Object.assign(aiMetadata, swarmData);
			detectedEngine = AIEngine.SWARMUI;
			confidence = Math.max(confidence, 0.9);
		} else if (AI_KEYWORDS.midjourney.some((k) => k.toLowerCase() === keyword)) {
			const mjData = parseMidjourneyDescription(text);
			Object.assign(aiMetadata, mjData);
			detectedEngine = AIEngine.MIDJOURNEY;
			confidence = Math.max(confidence, 0.8);
		} else if (AI_KEYWORDS.general.some((k) => k.toLowerCase() === keyword)) {
			const genericData = parseGenericAIData(text);
			Object.assign(aiMetadata, genericData);
			if (!detectedEngine) {
				detectedEngine = AIEngine.UNKNOWN;
				confidence = Math.max(confidence, 0.5);
			}
		}
	}
	return {
		aiMetadata,
		detectedEngine,
		confidence,
	};
}
function parseAutomatic1111Parameters(text: string): Partial<AIGenerationParameters> & Record<string, unknown> {
	try {
		const metadata: Partial<AIGenerationParameters> & Record<string, unknown> = {};
		const negativeIndex = text.indexOf("Negative prompt:");
		if (negativeIndex > 0) {
			metadata.prompt = text.substring(0, negativeIndex).trim();
			const afterNegative = text.substring(negativeIndex + 16);
			const stepsIndex = afterNegative.search(/\bSteps:/i);
			if (stepsIndex > 0) {
				metadata.negative_prompt = afterNegative.substring(0, stepsIndex).trim();
			}
		} else {
			const stepsIndex = text.search(/\bSteps:/i);
			if (stepsIndex > 0) {
				metadata.prompt = text.substring(0, stepsIndex).trim();
			}
		}
		const params = {
			steps: /Steps:\s*(\d+)/i,
			sampler: /Sampler:\s*([^,\n]+)/i,
			cfgScale: /CFG scale:\s*([\d.]+)/i,
			seed: /Seed:\s*(\d+)/i,
			size: /Size:\s*(\d+x\d+)/i,
			model: /Model:\s*([^,\n]+)/i,
			modelHash: /Model hash:\s*([^,\n]+)/i,
			denoise: /Denoising strength:\s*([\d.]+)/i,
			clipSkip: /Clip skip:\s*(\d+)/i,
		};
		for (const [key, regex] of Object.entries(params)) {
			const match = text.match(regex);
			if (match) {
				switch (key) {
					case "steps":
					case "seed":
					case "clipSkip":
						(metadata as any)[key] = Number.parseInt(match[1], 10);
						break;
					case "cfgScale":
					case "denoise":
						(metadata as any)[key] = Number.parseFloat(match[1]);
						break;
					default:
						(metadata as any)[key] = match[1].trim();
				}
			}
		}
		return metadata;
	} catch {
		return {};
	}
}
function parseComfyUIWorkflow(text: string): Partial<AIGenerationParameters> & Record<string, unknown> {
	try {
		const metadata: Partial<AIGenerationParameters> & Record<string, unknown> = {};
		let workflow: any;
		try {
			workflow = JSON.parse(text);
		} catch {
			return parseGenericAIData(text);
		}
		if (workflow && typeof workflow === "object") {
			for (const node of Object.values(workflow)) {
				if (typeof node === "object" && node !== null) {
					const nodeObj = node as any;
					if (nodeObj.class_type === "CLIPTextEncode" && nodeObj.inputs?.text) {
						if (!metadata.prompt) {
							metadata.prompt = nodeObj.inputs.text;
						} else if (!metadata.negative_prompt && nodeObj.inputs.text.toLowerCase().includes("negative")) {
							metadata.negative_prompt = nodeObj.inputs.text;
						}
					}
					if (nodeObj.class_type === "KSampler" && nodeObj.inputs) {
						if (nodeObj.inputs.steps) {
							metadata.steps = Number.parseInt(nodeObj.inputs.steps, 10);
						}
						if (nodeObj.inputs.cfg) {
							metadata.cfg_scale = Number.parseFloat(nodeObj.inputs.cfg);
						}
						if (nodeObj.inputs.sampler_name) {
							metadata.sampler = nodeObj.inputs.sampler_name;
						}
						if (nodeObj.inputs.scheduler) {
							metadata.scheduler = nodeObj.inputs.scheduler;
						}
						if (nodeObj.inputs.seed) {
							metadata.seed = Number.parseInt(nodeObj.inputs.seed, 10);
						}
						if (nodeObj.inputs.denoise) {
							metadata.denoise = Number.parseFloat(nodeObj.inputs.denoise);
						}
					}
					if (nodeObj.class_type === "CheckpointLoaderSimple" && nodeObj.inputs?.ckpt_name) {
						metadata.model = nodeObj.inputs.ckpt_name;
					}
				}
			}
			metadata.workflowId = Object.keys(workflow).length.toString();
			metadata.nodeCount = Object.keys(workflow).length;
		}
		return metadata;
	} catch {
		return {};
	}
}
function parseSwarmUIParameters(text: string): Partial<AIGenerationParameters> & Record<string, unknown> {
	try {
		const metadata: Partial<AIGenerationParameters> & Record<string, unknown> = {};
		let params: any;
		try {
			params = JSON.parse(text);
		} catch {
			return parseGenericAIData(text);
		}
		if (params && typeof params === "object") {
			if (params.prompt) {
				metadata.prompt = params.prompt;
			}
			if (params.negative_prompt) {
				metadata.negative_prompt = params.negative_prompt;
			}
			if (params.steps) {
				metadata.steps = Number.parseInt(params.steps, 10);
			}
			if (params.cfg_scale) {
				metadata.cfg_scale = Number.parseFloat(params.cfg_scale);
			}
			if (params.sampler) {
				metadata.sampler = params.sampler;
			}
			if (params.scheduler) {
				metadata.scheduler = params.scheduler;
			}
			if (params.seed) {
				metadata.seed = Number.parseInt(params.seed, 10);
			}
			if (params.model) {
				metadata.model = params.model;
			}
			if (params.denoise) {
				metadata.denoise = Number.parseFloat(params.denoise);
			}
			if (params.generation_time) {
				metadata.generation_time = Number.parseFloat(params.generation_time);
			}
			if (params.prep_time) {
				metadata.prep_time = Number.parseFloat(params.prep_time);
			}
		}
		return metadata;
	} catch {
		return {};
	}
}
function parseMidjourneyDescription(text: string): Partial<AIGenerationParameters> & Record<string, unknown> {
	try {
		const metadata: Partial<AIGenerationParameters> & Record<string, unknown> = {};
		metadata.prompt = text.trim();
		const params = {
			version: /--v\s+([\d.]+)/i,
			aspectRatio: /--ar\s+([\d:]+)/i,
			chaos: /--chaos\s+(\d+)/i,
			stylize: /--stylize\s+(\d+)/i,
			quality: /--quality\s+([\d.]+)/i,
			seed: /--seed\s+(\d+)/i,
		};
		for (const [key, regex] of Object.entries(params)) {
			const match = text.match(regex);
			if (match) {
				switch (key) {
					case "chaos":
					case "stylize":
					case "seed":
						(metadata as any)[key] = Number.parseInt(match[1], 10);
						break;
					case "quality":
						(metadata as any)[key] = Number.parseFloat(match[1]);
						break;
					default:
						(metadata as any)[key] = match[1].trim();
				}
			}
		}
		return metadata;
	} catch {
		return {};
	}
}
function parseGenericAIData(text: string): Partial<AIGenerationParameters> & Record<string, unknown> {
	try {
		const metadata: Partial<AIGenerationParameters> & Record<string, unknown> = {};
		if (text.length > 10) {
			if (!(text.includes(":") || text.includes("{")) && text.length > 50) {
				metadata.prompt = text.trim();
			} else {
				const lines = text.split("\n");
				for (const line of lines) {
					const colonIndex = line.indexOf(":");
					if (colonIndex > 0) {
						const key = line.substring(0, colonIndex).trim().toLowerCase();
						const value = line.substring(colonIndex + 1).trim();
						if (key.includes("prompt") && !key.includes("negative")) {
							metadata.prompt = value;
						} else if (key.includes("negative")) {
							metadata.negative_prompt = value;
						} else if (key.includes("model")) {
							metadata.model = value;
						} else if (key.includes("steps")) {
							metadata.steps = Number.parseInt(value, 10) || undefined;
						} else if (key.includes("cfg") || key.includes("scale")) {
							metadata.cfg_scale = Number.parseFloat(value) || undefined;
						} else if (key.includes("seed")) {
							metadata.seed = Number.parseInt(value, 10) || undefined;
						} else if (key.includes("sampler")) {
							metadata.sampler = value;
						}
					}
				}
			}
		}
		return metadata;
	} catch {
		return {};
	}
}
