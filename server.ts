import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: "15mb" }));

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in the server environment.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

const SKU_EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    brand: { type: Type.STRING, description: "Consumer brand name." },
    productName: { type: Type.STRING, description: "Product name without brand or pack size." },
    variant: { type: Type.STRING, description: "Flavour or variant if specified, e.g. Unsweetened, Classic, Spicy." },
    segment: {
      type: Type.STRING,
      description: "One of: meat, seafood, eggs, dairy.",
    },
    animalProductReplicated: {
      type: Type.STRING,
      description: "Conventional animal product substituted, e.g. Chicken, Mutton, Fish, Milk, Cheese, Yoghurt, Egg.",
    },
    productFormat: {
      type: Type.STRING,
      description: "Format e.g. Nuggets, Seekh Kebab, Burger Patty, Keema, Sausages, Chunks, Oat Milk, Almond Milk, Liquid Egg, Yogurt, Cheese Block.",
    },
    inclusionCriterionStatus: {
      type: Type.STRING,
      description: "One of: qualifying_substitute, broader_plant_protein, excluded_non_substitute.",
    },
    inclusionBasis: {
      type: Type.STRING,
      description: "Clear rationale explaining why the label or description identifies it as a substitute for meat, seafood, eggs, or dairy.",
    },
    mrpInr: { type: Type.NUMBER, description: "Maximum Retail Price in INR if shown, else 0." },
    sellingPriceInr: { type: Type.NUMBER, description: "Discounted/selling price in INR if shown separately from MRP, else 0." },
    unitQuantity: { type: Type.NUMBER, description: "Net weight or volume of a single unit in g or ml." },
    packCount: { type: Type.NUMBER, description: "Number of units in multipack (default 1)." },
    quantityUnit: { type: Type.STRING, description: "Strictly 'g' or 'ml'." },
    storageCondition: { type: Type.STRING, description: "One of: ambient, refrigerated, frozen." },
    consumptionFormat: { type: Type.STRING, description: "One of: ready_to_cook, ready_to_eat, ready_to_drink." },
    shelfLifeOriginal: { type: Type.STRING, description: "Original shelf life text on label or page, e.g. '12 months', '9 months at -18C'." },
    shelfLifeDays: { type: Type.NUMBER, description: "Estimated standardized shelf life in days, or 0 if unknown." },
    fullIngredients: { type: Type.STRING, description: "Full ingredient list verbatim." },
    mainProteinSources: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Primary protein or base sources e.g. Soy, Pea, Oats, Jackfruit, Almond, Mung Bean, Wheat.",
    },
    ingredientCount: { type: Type.NUMBER, description: "Total distinct ingredients counted from list." },
    nutritionBasis: { type: Type.STRING, description: "One of: per_100g, per_100ml, per_serving, not_disclosed." },
    energyKcal: { type: Type.NUMBER, description: "Energy in kcal on declared basis, or 0 if not disclosed." },
    proteinGrams: { type: Type.NUMBER, description: "Protein in grams on declared basis, or 0 if not disclosed." },
    fatGrams: { type: Type.NUMBER, description: "Total fat in grams on declared basis, or 0 if not disclosed." },
    carbsGrams: { type: Type.NUMBER, description: "Carbohydrates in grams on declared basis, or 0 if not disclosed." },
    sodiumMg: { type: Type.NUMBER, description: "Sodium in mg on declared basis, or 0 if not disclosed." },
    positioningSummary: { type: Type.STRING, description: "How the brand positions the product." },
    claims: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Marketing, nutrition, and health claims printed on pack or page (e.g. Plant-Based, High Protein, Dairy Free, Vegan, No Added Sugar, Cholesterol Free, Zero Trans Fat).",
    },
    manufacturedBy: { type: Type.STRING, description: "Manufacturer name & city if disclosed." },
    packagedBy: { type: Type.STRING, description: "Packager name if disclosed separately." },
    marketedBy: { type: Type.STRING, description: "Marketer / brand owner entity if disclosed." },
    distributedBy: { type: Type.STRING, description: "Distributor if disclosed." },
    manufacturingType: { type: Type.STRING, description: "e.g. In-house, Contract / Third-party, or empty if not disclosed." },
    retailers: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Named platforms or retailers mentioned.",
    },
    rawOcrSummary: { type: Type.STRING, description: "Verbatim key text blocks observed for side-by-side human checking." },
    uncertainFields: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "List of field names or observations with uncertain decimals, units, missing MRP, or ambiguous claims requiring human verification.",
    },
  },
};

const SYSTEM_PROMPT_GFI = `You are a meticulous food-label and market-research analyst for The Good Food Institute (GFI) India Smart Protein Products and Launches Tracker.
Rules:
1. Extract ONLY what is visibly printed on the packaging image or explicitly stated in the source page. Never fabricate an MRP, net weight, or company role.
2. Keep MRP separate from any discounted selling price.
3. Convert kilograms to grams (1 kg = 1000 g) and litres to millilitres (1 L = 1000 ml) so quantityUnit is strictly 'g' or 'ml'. If multipack (e.g. 6 x 200 ml), set unitQuantity=200 and packCount=6.
4. Preserve the exact nutrition reporting basis ('per_100g', 'per_100ml', or 'per_serving').
5. Eligibility screening: 'qualifying_substitute' applies only to finished consumer foods substituting meat, seafood, eggs, or dairy. General protein powders, protein bars, and shakes are 'excluded_non_substitute' or 'broader_plant_protein'.
6. Flag any decimal points, units, missing MRP, or ambiguous nutrition numbers in 'uncertainFields' so a human researcher verifies them.`;

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "gfi-india-smart-protein-tracker" });
});

app.post("/api/ai/ocr-label", async (req, res) => {
  try {
    const { imageBase64, mimeType, notes } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      notes?: string;
    };
    if (!imageBase64 || !mimeType) {
      res.status(400).json({ error: "imageBase64 and mimeType are required." });
      return;
    }

    const ai = getAiClient();
    const cleanedBase64 = imageBase64.includes(",") ? imageBase64.split(",")[1] : imageBase64;

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: cleanedBase64,
            },
          },
          {
            text: `Read this Indian food packaging label carefully using OCR. Extract all GFI India Smart Protein Tracker fields into JSON. Check decimals, units (g/ml/kcal/mg), MRP vs selling price, ingredients, company roles (Manufactured by / Marketed by), and storage instructions.${notes ? `\nResearcher note: ${notes}` : ""}`,
          },
        ],
      },
      config: {
        systemInstruction: SYSTEM_PROMPT_GFI,
        responseMimeType: "application/json",
        responseSchema: SKU_EXTRACTION_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim());
    res.json({ extracted: parsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to run label OCR.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/ai/extract-url", async (req, res) => {
  try {
    const { url, rawPageText } = req.body as { url?: string; rawPageText?: string };
    if (!url && !rawPageText) {
      res.status(400).json({ error: "Provide either a product page URL or raw product page text." });
      return;
    }

    const ai = getAiClient();
    let gatheredText = rawPageText?.trim() ?? "";

    if (url && !gatheredText) {
      const urlResponse = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Inspect the product page at ${url} and extract verbatim details for GFI India's Smart Protein Tracker: brand, product name, variant, MRP (INR), discounted/selling price (INR), net weight or volume, pack count, storage condition, consumption format, shelf life, full ingredient list, nutrition table (with exact per 100g / per 100ml / per serving basis), marketing/health claims, manufacturer/marketer/packager names, and delivery/availability notes in India.`,
        config: {
          tools: [{ urlContext: {} }],
        },
      });
      gatheredText = (urlResponse.text ?? "").trim();
      if (!gatheredText) {
        res.status(422).json({
          error: "Could not read content from that URL directly (the storefront may block automated reads). Paste the product page text below to extract cleanly.",
        });
        return;
      }
    }

    const structuredResponse = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: `Normalize the following Indian product page data into the GFI India SKU JSON schema. Source URL: ${url || "Pasted Page Text"}\n\n${gatheredText}`,
      config: {
        systemInstruction: SYSTEM_PROMPT_GFI,
        responseMimeType: "application/json",
        responseSchema: SKU_EXTRACTION_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const parsed = JSON.parse((structuredResponse.text ?? "{}").trim());
    res.json({
      extracted: parsed,
      rawSummary: gatheredText,
      sourceUrl: url || "",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to extract product details.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/ai/discover-launches", async (req, res) => {
  try {
    const { query, segment } = req.body as { query?: string; segment?: string };
    if (!query || !query.trim()) {
      res.status(400).json({ error: "Search query is required." });
      return;
    }

    const ai = getAiClient();
    const segmentText = segment && segment !== "all" ? ` in the ${segment} alternatives segment` : "";
    const searchResponse = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: `Find real finished consumer smart protein (plant-based, fermentation, or cultivated meat/seafood/egg/dairy substitute) products offered for sale in India${segmentText} matching: "${query.trim()}". Exclude generic protein powders, whey, or protein shakes unless they substitute an animal food. For each product found, note brand, product name, animal product replicated, format, pack size if known, MRP in INR if listed, and product page or retailer link.`,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const rawFindings = (searchResponse.text ?? "").trim();
    const groundingChunks =
      searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks
        ?.map((chunk) => ({
          title: chunk.web?.title || "Source",
          uri: chunk.web?.uri || "",
        }))
        .filter((c) => Boolean(c.uri)) ?? [];

    const structureResponse = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: `Convert these grounded search findings into a JSON array of candidate SKUs for researcher verification. Only include facts mentioned in the findings.\n\nFindings:\n${rawFindings}`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              brand: { type: Type.STRING },
              productName: { type: Type.STRING },
              segment: { type: Type.STRING },
              animalProductReplicated: { type: Type.STRING },
              productFormat: { type: Type.STRING },
              packSizeText: { type: Type.STRING },
              mrpInr: { type: Type.NUMBER },
              storageCondition: { type: Type.STRING },
              consumptionFormat: { type: Type.STRING },
              inclusionRationale: { type: Type.STRING },
              sourceUrl: { type: Type.STRING },
            },
          },
        },
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const candidates = JSON.parse((structureResponse.text ?? "[]").trim());
    res.json({
      candidates,
      summary: rawFindings,
      sources: groundingChunks,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to search for smart protein launches.";
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== "production") {
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`GFI India Smart Protein Tracker listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
