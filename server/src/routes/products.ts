import { Router } from "express";
import { listProducts, updateProductPrice } from "../services/product.service.js";
import { parseBody, updateProductPriceSchema } from "../validators/schemas.js";

export const productsRouter = Router();

productsRouter.get("/", async (_req, res, next) => {
  try {
    const products = await listProducts();
    res.json({ products });
  } catch (e) { next(e); }
});

productsRouter.patch("/:id", async (req, res, next) => {
  try {
    const body = parseBody(updateProductPriceSchema, req.body ?? {});
    const product = await updateProductPrice(req.params.id, body.sellingPrice);
    res.json({ product });
  } catch (e) { next(e); }
});
