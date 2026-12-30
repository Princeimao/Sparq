import { BaseRepository } from "./base.repository";

export class ProductRepository extends BaseRepository {
  async search(userId: string, query: string, limit = 5) {
    return this.prisma.product.findMany({
      take: limit,
      where: {
        userId,
        stock: { gt: 0 },
        name: {
          contains: query,
          mode: "insensitive",
        },
      },
    });
  }

  async findById(id: string, userId: string) {
    return this.prisma.product.findUnique({
      where: { id, userId, stock: { gt: 0 } },
    });
  }
}
