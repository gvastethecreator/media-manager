export interface BaseMetadata {
	color?: {
		colorType?: string;
		bitDepth?: number;
		compression?: string;
		hasAlpha?: boolean;
	};
	dimensions?: {
		width: number;
		height: number;
		megapixels?: number;
		aspectRatio?: string;
	};
	file?: {
		size: number;
		format: string;
		mimeType: string;
		filename: string;
	};
	png?: {
		filterMethod?: string;
		interlacing?: boolean;
	};
}
export interface AIGenerationParameters {
	cfg?: number;
	cfg_scale?: number;
	chaos?: number;
	checkpoint?: string;
	clip_skip?: number;
	denoise?: number;
	engine?: string;
	eta?: number;
	extra_params?: Record<string, unknown>;
	generation_time?: number;
	job_id?: string;
	model?: string;
	negative_prompt?: string;
	prep_time?: number;
	prompt?: string;
	quality?: number;
	sampler?: string;
	scheduler?: string;
	seed?: number | string;
	steps?: number;
	stylize?: number;
	subseed?: number;
	subseed_strength?: number;
	vae?: string;
	version?: string;
	workflow?: string;
	workflow_json?: Record<string, unknown>;
}
export enum AIEngine {
	AUTOMATIC1111 = "automatic1111",
	FORGE = "forge",
	COMFYUI = "comfyui",
	SWARMUI = "swarmui",
	MIDJOURNEY = "midjourney",
	INVOKEAI = "invokeai",
	NOVELAI = "novelai",
	IDEOGRAM = "ideogram",
	STABILITY_AI = "stability_ai",
	DALLE = "dalle",
	UNKNOWN = "unknown",
}
export interface OriginDetectionResult {
	confidence: number;
	engine: AIEngine;
	evidence: string[];
	version?: string;
}
export interface TechnicalMetadata {
	exif?: ExifData;
	iptc?: IptcData;
	rawTags?: Record<string, unknown>;
	xmp?: XmpData;
}
export interface ExifData {
	colorSpace?: number;
	compression?: number;
	dateTime?: string;
	dateTimeDigitized?: string;
	dateTimeOriginal?: string;
	exposureTime?: string;
	flash?: number;
	fNumber?: number;
	focalLength?: number;
	gps?: {
		latitude?: number;
		longitude?: number;
		altitude?: number;
		latitudeRef?: string;
		longitudeRef?: string;
		altitudeRef?: number;
		timestamp?: string;
		datestamp?: string;
	};
	imageHeight?: number;
	imageWidth?: number;
	iso?: number;
	make?: string;
	meteringMode?: number;
	model?: string;
	orientation?: number;
	resolutionUnit?: number;
	software?: string;
	whiteBalance?: number;
	xResolution?: number;
	yResolution?: number;
}
export interface IptcData {
	byline?: string;
	bylineTitle?: string;
	category?: string;
	city?: string;
	copyright?: string;
	country?: string;
	countryCode?: string;
	credit?: string;
	dateCreated?: string;
	description?: string;
	editorialUpdate?: string;
	fixture?: string;
	headline?: string;
	keywords?: string[];
	languageIdentifier?: string;
	source?: string;
	state?: string;
	supplementalCategories?: string[];
	timeCreated?: string;
	title?: string;
	urgency?: number;
}
export interface XmpData {
	cameraRawSettings?: Record<string, any>;
	createDate?: string;
	creator?: string[];
	creatorTool?: string;
	customFields?: Record<string, any>;
	description?: string;
	modifyDate?: string;
	photoshopColorMode?: number;
	photoshopHistory?: string;
	photoshopICCProfile?: string;
	rating?: number;
	rights?: string;
	subject?: string[];
	title?: string;
}
export interface Automatic1111Metadata extends AIGenerationParameters {
	engine: AIEngine.AUTOMATIC1111;
	forge_attention?: string;
	forge_memory?: string;
	hires_denoising_strength?: number;
	hires_steps?: number;
	hires_upscaler?: string;
	restore_faces?: boolean;
	tiling?: boolean;
}
export interface ComfyUIMetadata extends AIGenerationParameters {
	checkpoint_loader?: string;
	engine: AIEngine.COMFYUI;
	text_encode_nodes?: string[];
	vae_loader?: string;
	workflow_links?: unknown[];
	workflow_nodes?: Record<string, unknown>;
}
export interface SwarmUIMetadata extends AIGenerationParameters {
	aspect_ratio?: string;
	batch_count?: number;
	batch_size?: number;
	engine: AIEngine.SWARMUI;
	gpu_memory?: number;
	total_time?: number;
}
export interface MidjourneyMetadata extends AIGenerationParameters {
	aspect_ratio?: string;
	author?: string;
	character_reference?: string;
	command_params?: Record<string, unknown>;
	engine: AIEngine.MIDJOURNEY;
	job_type?: string;
	reference_image?: string;
	style_reference?: string;
}
export interface IdeogramMetadata extends AIGenerationParameters {
	engine: AIEngine.IDEOGRAM;
	exif_engine_hint?: string;
}
export interface VideoMetadata extends BaseMetadata {
	ai_generation?: AIGenerationParameters;
	aiMetadata?: Record<string, any>;
	audio_codec?: string;
	audioChannels?: number;
	audioCodec?: string;
	audioSampleRate?: number;
	bitrate?: number;
	container?: string;
	container_format?: string;
	createdAt?: string;
	duration?: number;
	filename?: string;
	format?: string;
	frame_rate?: number;
	frameRate?: number;
	height?: number;
	modifiedAt?: string;
	resolution?: string;
	size?: number;
	video_codec?: string;
	videoCodec?: string;
	videoProfile?: string;
	width?: number;
}
export interface MetadataExtractionResult {
	ai_metadata?:
		| StructuredAIMetadata
		| Automatic1111Metadata
		| ComfyUIMetadata
		| SwarmUIMetadata
		| MidjourneyMetadata
		| IdeogramMetadata
		| AIGenerationParameters;
	base: BaseMetadata;
	c2pa?: Record<string, unknown>;
	errors: string[];
	exif?: Record<string, unknown>;
	iptc?: Record<string, unknown>;
	origin?: OriginDetectionResult;
	parser_used?: string;
	processing_time?: number;
	success: boolean;
	video_metadata?: VideoMetadata;
	warnings: string[];
	xmp?: Record<string, unknown>;
}
export interface MetadataExtractionOptions {
	debug?: boolean;
	extract_ai_metadata?: boolean;
	extract_c2pa?: boolean;
	extract_exif?: boolean;
	extract_iptc?: boolean;
	extract_thumbnail?: boolean;
	extract_video_metadata?: boolean;
	extract_xmp?: boolean;
	include_raw_data?: boolean;
	max_file_size?: number;
	thumbnail_time?: number;
	timeout?: number;
}
export interface ParserResult {
	confidence: number;
	data?: AIGenerationParameters;
	detected: boolean;
	errors?: string[];
}
export interface MetadataParser {
	canParse(metadata: Record<string, unknown>): Promise<boolean>;
	engine: AIEngine;
	name: string;
	parse(metadata: Record<string, unknown>): Promise<ParserResult>;
}
export interface AIEngineParser {
	engines: AIEngine[];
	matches(metadata: Record<string, unknown>): Promise<boolean> | boolean;
	name: string;
	parse(metadata: Record<string, unknown>): Promise<StructuredAIMetadata | null>;
	priority?: number;
}
export interface StructuredAIMetadataCommon extends AIGenerationParameters {
	confidence?: number;
	engine: AIEngine;
	evidence?: string[];
}
export interface StructuredAIMetadata {
	automatic1111?: Automatic1111Metadata;
	comfyui?: ComfyUIMetadata;
	common: StructuredAIMetadataCommon;
	engine: AIEngine;
	errors?: string[];
	ideogram?: IdeogramMetadata;
	legacy_flat: AIGenerationParameters;
	midjourney?: MidjourneyMetadata;
	swarmui?: SwarmUIMetadata;
	warnings?: string[];
}
export type SupportedEngine =
	| AIEngine.AUTOMATIC1111
	| AIEngine.FORGE
	| AIEngine.COMFYUI
	| AIEngine.SWARMUI
	| AIEngine.MIDJOURNEY
	| AIEngine.INVOKEAI
	| AIEngine.NOVELAI
	| AIEngine.IDEOGRAM;
export type VideoFormat = "mp4" | "mov" | "avi" | "webm" | "mkv" | "wmv" | "flv";
export type ImageFormat = "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "tiff";
export type SupportedFormat = VideoFormat | ImageFormat;
