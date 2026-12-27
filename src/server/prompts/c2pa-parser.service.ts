export interface C2PAData {
	claimChain?: Array<{
		label: string;
		timestamp: string;
		actor?: string;
		softwareAgent?: string;
	}>;
	contentHash?: string;
	format?: string;
	hasCredentials: boolean;
	issuer?: string;
	issuerName?: string;
	isValid?: boolean;
	manifestHash?: string;
	validationErrors?: string[];
	version?: string;
	warnings?: string[];
}
export async function hasC2PACredentials(buffer: Buffer): Promise<boolean> {
	try {
		if (isJPEG(buffer)) {
			return await checkJPEGForC2PA(buffer);
		}
		if (isPNG(buffer)) {
			return await checkPNGForC2PA(buffer);
		}
		return await checkGenericC2PA(buffer);
	} catch {
		return false;
	}
}
export async function extractC2PAData(buffer: Buffer): Promise<C2PAData | null> {
	try {
		const hasCredentials = await hasC2PACredentials(buffer);
		if (!hasCredentials) {
			return {
				hasCredentials: false,
				warnings: ["No content credentials found"],
			};
		}
		const result: C2PAData = {
			hasCredentials: true,
			isValid: false,
			warnings: ["Unverified content credentials"],
		};
		const basicData = await extractBasicC2PAInfo(buffer);
		if (basicData) {
			Object.assign(result, basicData);
		}
		return result;
	} catch (error) {
		return {
			hasCredentials: false,
			validationErrors: [`Extraction error: ${error}`],
		};
	}
}
function isJPEG(buffer: Buffer): boolean {
	return buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xd8;
}
function isPNG(buffer: Buffer): boolean {
	const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	return buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE);
}
async function checkJPEGForC2PA(buffer: Buffer): Promise<boolean> {
	try {
		let offset = 2;
		while (offset < buffer.length - 4) {
			if (buffer[offset] !== 0xff) break;
			const marker = buffer[offset + 1];
			const segmentLength = buffer.readUInt16BE(offset + 2);
			if (marker === 0xe1 || marker === 0xeb) {
				const segmentData = buffer.subarray(offset + 4, offset + 2 + segmentLength);
				if (await checkSegmentForC2PA(segmentData)) {
					return true;
				}
			}
			offset += 2 + segmentLength;
		}
		return false;
	} catch {
		return false;
	}
}
async function checkPNGForC2PA(buffer: Buffer): Promise<boolean> {
	try {
		let offset = 8;
		while (offset + 8 <= buffer.length) {
			const length = buffer.readUInt32BE(offset);
			const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
			if (["tEXt", "zTXt", "iTXt"].includes(type)) {
				const data = buffer.subarray(offset + 8, offset + 8 + length);
				if (await checkSegmentForC2PA(data)) {
					return true;
				}
			}
			offset += 8 + length + 4;
			if (type === "IEND") break;
		}
		return false;
	} catch {
		return false;
	}
}
async function checkGenericC2PA(buffer: Buffer): Promise<boolean> {
	try {
		const c2paPatterns = ["c2pa", "contentauth", "provenance", "manifest", "claim_generator", "signature"];
		const bufferStr = buffer.toString("utf8").toLowerCase();
		return c2paPatterns.some((pattern) => bufferStr.includes(pattern));
	} catch {
		return false;
	}
}
async function checkSegmentForC2PA(data: Buffer): Promise<boolean> {
	try {
		const dataStr = data.toString("utf8").toLowerCase();
		const c2paIndicators = [
			"c2pa",
			"contentauth",
			"content authenticity",
			"provenance",
			"claim_generator",
			"assertion",
			"manifest_store",
		];
		return c2paIndicators.some((indicator) => dataStr.includes(indicator));
	} catch {
		return false;
	}
}
async function extractBasicC2PAInfo(buffer: Buffer): Promise<Partial<C2PAData> | null> {
	try {
		const bufferStr = buffer.toString("utf8");
		const result: Partial<C2PAData> = {};
		const timestampMatch = bufferStr.match(/"timestamp":\s*"([^"]+)"/);
		if (timestampMatch) {
			result.claimChain = [
				{
					label: "Found timestamp",
					timestamp: timestampMatch[1],
				},
			];
		}
		const softwareMatch = bufferStr.match(/"software_agent":\s*"([^"]+)"/);
		if (softwareMatch && result.claimChain) {
			result.claimChain[0].softwareAgent = softwareMatch[1];
		}
		const formatMatch = bufferStr.match(/"format":\s*"([^"]+)"/);
		if (formatMatch) {
			result.format = formatMatch[1];
		}
		return Object.keys(result).length > 0 ? result : null;
	} catch {
		return null;
	}
}
