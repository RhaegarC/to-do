import { Hono } from "hono";
import { API_PREFIX } from "../shared/constants";

const app = new Hono().basePath(API_PREFIX);

export default app;
