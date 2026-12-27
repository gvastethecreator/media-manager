import { AIEngine, type AIEngineParser, type StructuredAIMetadata } from "../metadata-origin.types";
import { automatic1111Parser } from "./parser-automatic1111";
import { comfyuiParser } from "./parser-comfyui";
import { midjourneyParser } from "./parser-midjourney";
import { swarmuiParser } from "./parser-swarmui";
const parsers: AIEngineParser[] = [automatic1111Parser, comfyuiParser, swarmuiParser, midjourneyParser];
parsers.sort((a, b) => (b.priority || 0) - (a.priority || 0));
export function getParserForEngine(engine: AIEngine): AIEngineParser | undefined {
	return parsers.find((p) => p.engines.includes(engine));
}
export async function runParsers(
	metadata: Record<string, unknown>,
	engineHint?: AIEngine,
): Promise<StructuredAIMetadata | null> {
	if (engineHint) {
		const hinted = getParserForEngine(engineHint);
		if (hinted && (await hinted.matches(metadata))) {
			const parsed = await hinted.parse(metadata);
			if (parsed) return parsed;
		}
	}
	for (const parser of parsers) {
		try {
			const matches = await parser.matches(metadata);
			if (!matches) continue;
			const parsed = await parser.parse(metadata);
			if (parsed) return parsed;
		} catch {
			// Some generators store malformed data alongside a valid prompt from another engine.
			continue;
		}
	}
	return null;
}
export function listRegisteredParsers(): string[] {
	return parsers.map((p) => `${p.name}(${p.engines.join(",")})`);
}
