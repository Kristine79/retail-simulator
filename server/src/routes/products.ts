import { Router } from "express";
import { listProducts, updateProductPrice } from "../services/product.service.js";

export const productsRouter = Router();

productsRouter.get("/", async (_req, res, next) => {
  try {
    const products = await listProducts();
    res.json({ products });
  } catch (e) { next(e); }
});

productsRouter.patch("/:id", async (req, res, next) => {
  try {
    const product = await updateProductPrice(req.params.id, req.body?.sellingPrice);
    res.json({ product });
  } catch (e) { next(e); }
});
