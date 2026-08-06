// Holds external Konva node instances without making registry mutations reactive to Svelte.

export class KonvaNodeRegistry<TKey, TNode> implements Iterable<[TKey, TNode]> {
  private readonly nodes = new Map<TKey, TNode>();

  [Symbol.iterator](): IterableIterator<[TKey, TNode]> {
    return this.nodes[Symbol.iterator]();
  }

  values(): IterableIterator<TNode> {
    return this.nodes.values();
  }

  get(key: TKey): TNode | undefined {
    return this.nodes.get(key);
  }

  set(key: TKey, node: TNode): void {
    this.nodes.set(key, node);
  }

  delete(key: TKey): void {
    this.nodes.delete(key);
  }
}
