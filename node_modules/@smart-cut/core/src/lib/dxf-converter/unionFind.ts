/**
 * Union-Find (Disjoint Set Union) data structure
 * Dùng để group các contours thuộc cùng 1 part
 *
 * Time complexity:
 * - find(): O(α(n)) ≈ O(1) với path compression
 * - union(): O(α(n)) ≈ O(1) với union by rank
 */
export class UnionFind {
  private parent: number[];
  private rank: number[];
  private size: number;

  constructor(n: number) {
    this.size = n;
    this.parent = Array(n)
      .fill(0)
      .map((_, i) => i);
    this.rank = Array(n).fill(0);
  }

  /**
   * Find root của element x với path compression
   */
  find(x: number): number {
    if (x < 0 || x >= this.size) {
      throw new Error(`UnionFind: index ${x} out of bounds [0, ${this.size})`);
    }

    if (this.parent[x] !== x) {
      // Path compression: point directly to root
      this.parent[x] = this.find(this.parent[x]);
    }
    return this.parent[x];
  }

  /**
   * Union 2 sets chứa x và y với union by rank
   */
  union(x: number, y: number): void {
    const rootX = this.find(x);
    const rootY = this.find(y);

    if (rootX === rootY) return; // Already in same set

    // Union by rank: attach smaller tree under larger tree
    if (this.rank[rootX] < this.rank[rootY]) {
      this.parent[rootX] = rootY;
    } else if (this.rank[rootX] > this.rank[rootY]) {
      this.parent[rootY] = rootX;
    } else {
      this.parent[rootY] = rootX;
      this.rank[rootX]++;
    }
  }

  /**
   * Check if x và y thuộc cùng 1 set
   */
  connected(x: number, y: number): boolean {
    return this.find(x) === this.find(y);
  }

  /**
   * Get all groups (mỗi group là array of indices)
   */
  getGroups(): Map<number, number[]> {
    const groups = new Map<number, number[]>();

    for (let i = 0; i < this.size; i++) {
      const root = this.find(i);
      if (!groups.has(root)) {
        groups.set(root, []);
      }
      groups.get(root)!.push(i);
    }

    return groups;
  }

  /**
   * Get number of distinct groups
   */
  getGroupCount(): number {
    const roots = new Set<number>();
    for (let i = 0; i < this.size; i++) {
      roots.add(this.find(i));
    }
    return roots.size;
  }
}
