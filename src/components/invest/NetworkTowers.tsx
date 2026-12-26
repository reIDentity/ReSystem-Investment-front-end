import type { MultichainWalletResponse } from "@/lib/platform/api.generated";
import type { Cell } from "@/lib/blocks";
import { Blocks } from "../blocks/Blocks";
import { networkName, usdtFigure, usdtSix } from "./networks";

/** One storey is 4 x 3 blocks. */
const STOREY = 12;
const cell = (i: number, floor: number): Cell => [i % 4, floor + Math.floor(i / STOREY), Math.floor((i % STOREY) / 4)];
const BASE = Array.from({ length: STOREY }, (_, i) => cell(i, 0));

/** How many of the 100 blocks stand for this part. Something is never drawn as nothing. */
export function blocksOf(part: bigint, total: bigint) {
  if (part <= 0n || total <= 0n) return 0;
  return Math.max(1, Number((part * 200n + total) / (total * 2n)));
}

/** The wallet's USDT as 100 blocks, stacked on the network each part is on. */
export function NetworkTowers({ wallet }: { wallet: MultichainWalletResponse }) {
  const parts = wallet.networks.map(network => ({ key: network.network, value: usdtSix(network.usdt.balanceAtomic, network.usdt.decimals) }));
  const total = parts.reduce((sum, part) => sum + (part.value ?? 0n), 0n);
  if (total === 0n) return null;
  const towers = parts.map(part => ({ ...part, blocks: blocksOf(part.value ?? 0n, total) }));
  const room: Cell = [4, 1 + Math.ceil(Math.max(...towers.map(t => t.blocks)) / STOREY), 3];
  return (
    <figure className="iv-towers">
      <ul>
        {towers.map(({ key, value, blocks }) => (
          <li key={key}>
            <Blocks id={`tower-${blocks}`} cells={[...BASE, ...Array.from({ length: blocks }, (_, i) => cell(i, 1))]} tone={i => (i < STOREY ? "ink" : "white")} yaw={36} pitch={24} room={room} />
            <b className="num">{value === null ? <span aria-label="Unavailable">—</span> : usdtFigure(value)}</b>
            <small>{networkName(key)}</small>
          </li>
        ))}
      </ul>
      <figcaption className="fine">Each white block is 1% of your USDT.</figcaption>
    </figure>
  );
}
