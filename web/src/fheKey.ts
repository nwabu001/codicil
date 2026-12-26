import type { web } from "@zama-fhe/sdk/web";
import { fheChain, isLocal } from "./chain";

type FheEncryptionKeyBytes = NonNullable<NonNullable<Parameters<typeof web>[0]>["fheEncryptionKey"]>;

// Zama's public encryption key and its proof parameters (about 5 MB) normally come from one storage bucket,
// which some networks reach slowly or not at all. This site serves a copy. It needs no trust: the SDK checks
// both files against the fingerprints in Zama's KMSGeneration contract before it uses them.
const PUBLIC_KEY_ID = "1809251394333065553493296640760748560207343510400633813116524750123642650627";
const CRS_ID = "2261564242916331941866620800950935700259179388000792266395655937654553313284";

async function bytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  // A missing file falls through to index.html, so check the type too.
  if (!response.ok || response.headers.get("content-type")?.includes("text/html")) throw new Error(`No file at ${url}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** This site's copy, or undefined when Zama has rotated the key. The SDK then downloads the new one itself. */
export async function siteKey(): Promise<FheEncryptionKeyBytes | undefined> {
  if (isLocal) return undefined;
  try {
    const { relayerUrl, id: chainId } = fheChain;
    const current = await (await fetch(`${relayerUrl}/v2/keyurl`)).json();
    const { fheKeyInfo, crs } = current.response;
    if (fheKeyInfo[0].fhePublicKey.dataId !== PUBLIC_KEY_ID || crs["2048"].dataId !== CRS_ID) return undefined;
    const [publicKey, params] = await Promise.all([bytes("/fhe/public-key-3.bin"), bytes("/fhe/crs-4.bin")]);
    return {
      publicKeyBytes: { id: PUBLIC_KEY_ID, bytes: publicKey },
      crsBytes: { id: CRS_ID, capacity: 2048, bytes: params },
      metadata: { relayerUrl, chainId },
    } as FheEncryptionKeyBytes;
  } catch {
    return undefined;
  }
}
