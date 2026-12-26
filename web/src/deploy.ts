/** Development only: `npm run dev`, then open /deploy.html. Not part of the production build. */
import "@fontsource-variable/besley";
import "@fontsource-variable/public-sans";
import "./styles.css";
import { createWalletClient, custom, type Abi, type Hex } from "viem";
import artifact from "../../contracts/out/Codicil.sol/Codicil.json";
import { chain, CUSDC, isLocal } from "./chain";
import { explain } from "./codicil";
import { connect, discoverWallets, publicClient, type WalletOption } from "./wallet";

const MIN_PERIOD = 60;
const status = document.getElementById("status")!;
const list = document.getElementById("wallets")!;

async function deploy(option: WalletOption) {
  const account = await connect(option.provider);
  const wallet = createWalletClient({ account, chain, transport: custom(option.provider) });
  status.textContent = `Connected as ${account}. Confirm the deployment in your wallet.`;
  const hash = await wallet.deployContract({
    abi: artifact.abi as Abi,
    bytecode: artifact.bytecode.object as Hex,
    args: [CUSDC, MIN_PERIOD],
  });
  status.textContent = `Sent ${hash}. Waiting for it to be mined.`;
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  status.textContent =
    receipt.status === "success" ? `Deployed at ${receipt.contractAddress}` : `The deployment failed: ${hash}`;
}

if (isLocal) (await import("./devWallet")).installDevWallet();
discoverWallets((wallets) => {
  list.replaceChildren(
    ...wallets.map((w) => {
      const button = document.createElement("button");
      button.className = "primary";
      button.textContent = `Deploy with ${w.name}`;
      button.onclick = async () => {
        button.disabled = true;
        await deploy(w).catch((error) => (status.textContent = explain(error)));
        button.disabled = false;
      };
      return button;
    }),
  );
});
