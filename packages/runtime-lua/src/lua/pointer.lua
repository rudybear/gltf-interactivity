-- JSON Pointer Template resolver for compiled `rt.ptrGet`/`rt.ptrSet` calls.
-- Transcribed from packages/runtime-lib/src/pointer.ts (itself a port of
-- packages/runtime/src/interpreter.ts's pointer machinery): plain
-- property/array traversal, TRS defaults, node matrix/globalMatrix (get +
-- set), morph-target weights (get + set), ref-typed sibling-collection
-- reads, and the KHR_interactivity host-fed/runtime virtual pointers.
-- pointer/get, pointer/set and pointer/interpolate are additionally gated by
-- the Object Model table (OM_TABLE_ROWS; see ptr_resolveObjectModelEntry).
--
-- Every function here is a plain global (no Lua module system — this file
-- is concatenated into one chunk with the rest of runtime-lua; see
-- run-compiled-lua.ts) prefixed `ptr_` to avoid colliding with the other
-- runtime-lua files' globals.
--
-- Indexing note: glTF JSON array indices are 0-based (the glTF spec's own
-- convention, baked into pointer strings like "/nodes/3"); every place
-- below that turns such an index into a Lua table access adds 1. Lua
-- doesn't distinguish "array" from "object" tables the way JS's
-- Array.isArray does — this runtime uses `type(x) == "table"` as the
-- equivalent test everywhere, which is exact for every field this pointer
-- resolver touches (weights/children/matrix/translation/min/max/etc. are
-- always either a genuine JSON array or absent in valid glTF — never a
-- plain object — so there's no realistic ambiguity for the conformance
-- corpus this runtime targets).

local function ptr_decodeToken(token)
  return token:gsub("~1", "/"):gsub("~0", "~")
end

-- Object Model pointer table (generated from packages/kernel/src/object-model-table.ts by
-- scripts/gen-om-table.mjs; rows are "shape|type|access", `#` = any index segment).
-- BEGIN GENERATED OM TABLE
local OM_TABLE_ROWS = {
  "/animations.length|int|ro",
  "/animations/#|ref|ro",
  "/cameras.length|int|ro",
  "/cameras/#|ref|ro",
  "/cameras/#/orthographic/xmag|float|rw",
  "/cameras/#/orthographic/ymag|float|rw",
  "/cameras/#/orthographic/zfar|float|rw",
  "/cameras/#/orthographic/znear|float|rw",
  "/cameras/#/perspective/aspectRatio|float|rw",
  "/cameras/#/perspective/yfov|float|rw",
  "/cameras/#/perspective/zfar|float|rw",
  "/cameras/#/perspective/znear|float|rw",
  "/extensions/KHR_lights_punctual/lights.length|int|ro",
  "/extensions/KHR_lights_punctual/lights/#|ref|ro",
  "/extensions/KHR_lights_punctual/lights/#/color|float3|rw",
  "/extensions/KHR_lights_punctual/lights/#/intensity|float|rw",
  "/extensions/KHR_lights_punctual/lights/#/range|float|rw",
  "/extensions/KHR_lights_punctual/lights/#/spot/innerConeAngle|float|rw",
  "/extensions/KHR_lights_punctual/lights/#/spot/outerConeAngle|float|rw",
  "/materials.length|int|ro",
  "/materials/#|ref|ro",
  "/materials/#/alphaCutoff|float|rw",
  "/materials/#/doubleSided|bool|ro",
  "/materials/#/emissiveFactor|float3|rw",
  "/materials/#/emissiveTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/emissiveTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/emissiveTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_anisotropy/anisotropyRotation|float|rw",
  "/materials/#/extensions/KHR_materials_anisotropy/anisotropyStrength|float|rw",
  "/materials/#/extensions/KHR_materials_anisotropy/anisotropyTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_anisotropy/anisotropyTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_anisotropy/anisotropyTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatFactor|float|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatNormalTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatNormalTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatNormalTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatNormalTexture/scale|float|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatRoughnessFactor|float|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatRoughnessTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatRoughnessTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatRoughnessTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_clearcoat/clearcoatTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionColorTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionColorTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionColorTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_diffuse_transmission/diffuseTransmissionTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_dispersion/dispersion|float|rw",
  "/materials/#/extensions/KHR_materials_emissive_strength/emissiveStrength|float|rw",
  "/materials/#/extensions/KHR_materials_ior/ior|float|rw",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceFactor|float|rw",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceIor|float|rw",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessMaximum|float|rw",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessMinimum|float|rw",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_iridescence/iridescenceThicknessTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_retroreflection/retroreflectionTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_retroreflection/retroreflectionTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_retroreflection/retroreflectionTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_sheen/sheenColorFactor|float3|rw",
  "/materials/#/extensions/KHR_materials_sheen/sheenColorTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_sheen/sheenColorTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_sheen/sheenColorTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_sheen/sheenRoughnessFactor|float|rw",
  "/materials/#/extensions/KHR_materials_sheen/sheenRoughnessTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_sheen/sheenRoughnessTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_sheen/sheenRoughnessTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_specular/specularColorFactor|float3|rw",
  "/materials/#/extensions/KHR_materials_specular/specularColorTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_specular/specularColorTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_specular/specularColorTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_specular/specularFactor|float|rw",
  "/materials/#/extensions/KHR_materials_specular/specularTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_specular/specularTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_specular/specularTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_transmission/transmissionFactor|float|rw",
  "/materials/#/extensions/KHR_materials_transmission/transmissionTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_transmission/transmissionTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_transmission/transmissionTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/extensions/KHR_materials_volume/attenuationColor|float3|rw",
  "/materials/#/extensions/KHR_materials_volume/attenuationDistance|float|rw",
  "/materials/#/extensions/KHR_materials_volume/thicknessFactor|float|rw",
  "/materials/#/extensions/KHR_materials_volume/thicknessTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/extensions/KHR_materials_volume/thicknessTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/extensions/KHR_materials_volume/thicknessTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/normalTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/normalTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/normalTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/normalTexture/scale|float|rw",
  "/materials/#/occlusionTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/occlusionTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/occlusionTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/occlusionTexture/strength|float|rw",
  "/materials/#/pbrMetallicRoughness/baseColorFactor|float4|rw",
  "/materials/#/pbrMetallicRoughness/baseColorTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/pbrMetallicRoughness/baseColorTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/pbrMetallicRoughness/baseColorTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/pbrMetallicRoughness/metallicFactor|float|rw",
  "/materials/#/pbrMetallicRoughness/metallicRoughnessTexture/extensions/KHR_texture_transform/offset|float2|rw",
  "/materials/#/pbrMetallicRoughness/metallicRoughnessTexture/extensions/KHR_texture_transform/rotation|float|rw",
  "/materials/#/pbrMetallicRoughness/metallicRoughnessTexture/extensions/KHR_texture_transform/scale|float2|rw",
  "/materials/#/pbrMetallicRoughness/roughnessFactor|float|rw",
  "/meshes.length|int|ro",
  "/meshes/#|ref|ro",
  "/meshes/#/primitives.length|int|ro",
  "/meshes/#/primitives/#|ref|ro",
  "/meshes/#/primitives/#/material|ref|ro",
  "/nodes.length|int|ro",
  "/nodes/#|ref|ro",
  "/nodes/#/camera|ref|ro",
  "/nodes/#/children.length|int|ro",
  "/nodes/#/children/#|ref|ro",
  "/nodes/#/extensions/KHR_lights_punctual/light|ref|ro",
  "/nodes/#/extensions/KHR_node_hoverability/hoverable|bool|rw",
  "/nodes/#/extensions/KHR_node_selectability/selectable|bool|rw",
  "/nodes/#/extensions/KHR_node_visibility/visible|bool|rw",
  "/nodes/#/globalMatrix|float4x4|ro",
  "/nodes/#/matrix|float4x4|ro",
  "/nodes/#/mesh|ref|ro",
  "/nodes/#/parent|ref|ro",
  "/nodes/#/rotation|float4|rw",
  "/nodes/#/scale|float3|rw",
  "/nodes/#/skin|ref|ro",
  "/nodes/#/translation|float3|rw",
  "/nodes/#/weights|float[]|rw",
  "/nodes/#/weights.length|int|ro",
  "/nodes/#/weights/#|float|rw",
  "/scene|ref|ro",
  "/scenes.length|int|ro",
  "/scenes/#|ref|ro",
  "/scenes/#/nodes.length|int|ro",
  "/scenes/#/nodes/#|ref|ro",
  "/skins.length|int|ro",
  "/skins/#|ref|ro",
  "/skins/#/joints.length|int|ro",
  "/skins/#/joints/#|ref|ro",
  "/skins/#/skeleton|ref|ro",
}
-- END GENERATED OM TABLE

-- Unlike Lua's `string.gmatch("[^/]+")` (which silently drops empty
-- segments), this keeps them — needed for buildEffectivePointer/
-- extractPointerParams, which must see the pointer template's leading ""
-- segment (from a leading "/") the same way TS's plain `.split("/")` does.
local function ptr_splitKeepEmpty(s)
  local out = {}
  local start = 1
  while true do
    local i = s:find("/", start, true)
    if not i then
      out[#out + 1] = s:sub(start)
      break
    end
    out[#out + 1] = s:sub(start, i - 1)
    start = i + 1
  end
  return out
end

-- Like ptr_splitKeepEmpty but drops empty segments (TS's
-- `.split("/").filter(Boolean)`), for resolved-pointer token walks.
local function ptr_splitTokens(s)
  local out = {}
  for tok in s:gmatch("[^/]+") do
    out[#out + 1] = ptr_decodeToken(tok)
  end
  return out
end

local function ptr_hasStaticMatrix(node)
  return type(node) == "table" and type(node.matrix) == "table" and #node.matrix == 16
end

local function ptr_computeLocalMatrix(node)
  if type(node) == "table" and type(node.matrix) == "table" and #node.matrix == 16 then
    local out = {}
    for i = 1, 16 do out[i] = node.matrix[i] + 0.0 end
    return out
  end
  local t = { 0, 0, 0 }
  local r = { 0, 0, 0, 1 }
  local s = { 1, 1, 1 }
  if type(node) == "table" then
    if type(node.translation) == "table" then t = node.translation end
    if type(node.rotation) == "table" then r = node.rotation end
    if type(node.scale) == "table" then s = node.scale end
  end
  return kmath_mat4Compose(t, r, s)
end

-- nodeIndex is 0-based.
local function ptr_findParent(gltf, nodeIndex)
  local nodes = (gltf and gltf.nodes) or {}
  for i = 1, #nodes do
    local children = nodes[i] and nodes[i].children
    if type(children) == "table" then
      for _, c in ipairs(children) do
        if c == nodeIndex then return i - 1 end
      end
    end
  end
  return -1
end

local function ptr_computeGlobalMatrix(gltf, nodeIndex, cache)
  local cached = cache[nodeIndex]
  if cached then return cached end
  local nodes = gltf and gltf.nodes
  local localMatrix = ptr_computeLocalMatrix(nodes and nodes[nodeIndex + 1])
  local parent = ptr_findParent(gltf, nodeIndex)
  local global
  if parent >= 0 then
    global = kmath_mat4Mul(ptr_computeGlobalMatrix(gltf, parent, cache), localMatrix)
  else
    global = localMatrix
  end
  cache[nodeIndex] = global
  return global
end

local function ptr_getMeshTargetCount(mesh)
  local primitives = mesh and mesh.primitives
  if type(primitives) ~= "table" or #primitives == 0 then return 0 end
  local targets = primitives[1].targets
  if type(targets) == "table" then return #targets end
  return 0
end

-- startIndex is 0-based; returns a 0-based node index or nil.
local function ptr_findMeshNodeIndex(gltf, startIndex)
  local nodes = gltf and gltf.nodes
  if type(nodes) ~= "table" or startIndex < 0 or startIndex >= #nodes then return nil end
  local visited = {}
  local queue = { startIndex }
  local qi = 1
  while qi <= #queue do
    local index = queue[qi]
    qi = qi + 1
    if index ~= nil and not visited[index] then
      visited[index] = true
      local node = nodes[index + 1]
      if node and type(node.mesh) == "number" then
        return index
      end
      local children = node and node.children
      if type(children) == "table" then
        for _, c in ipairs(children) do
          if type(c) == "number" then
            queue[#queue + 1] = c
          end
        end
      end
    end
  end
  return nil
end

-- Object Model table helpers: line-for-line port of
-- packages/kernel/src/object-model-table.ts (omShape / isExtrasPointer /
-- lookupObjectModelPointer / omIndicesInRange / resolveOmRef /
-- resolveObjectModelEntry). Rules applied on top of the generic JSON walk:
--   1. a resolved pointer must match a template of OM_TABLE_ROWS (else it is
--      unresolvable), except pointers under an `extras` object;
--   2. every array index of the pointer must be inside the actual array;
--   3. the matched template's type must equal the node's configured type and
--      pointer/set targets must not be read-only (see ptr_canWritePointer).
-- Tokens are 0-based glTF indices; Lua table accesses add 1.
local ptr_omByShape = {}
for _, row in ipairs(OM_TABLE_ROWS) do
  local shape, otype, access = row:match("^(.-)|(.-)|(.-)$")
  ptr_omByShape[shape] = { shape = shape, type = otype, access = access }
end

local function ptr_isIndexToken(tok) return tok:match("^%d+$") ~= nil end

-- Replaces every all-digit segment with `#`.
local function ptr_omShape(resolved)
  local tokens = ptr_splitTokens(resolved)
  for i, tok in ipairs(tokens) do
    if ptr_isIndexToken(tok) then tokens[i] = "#" end
  end
  return "/" .. table.concat(tokens, "/")
end

local function ptr_isExtrasPointer(resolved)
  for _, tok in ipairs(ptr_splitTokens(resolved)) do
    if tok == "extras" then return true end
  end
  return false
end

-- Extension Object Model templates (draft / vendor extensions): builds the
-- instance-scoped shape -> entry map a host passes as
-- `options.objectModelExtensions` (an array of
-- { template, type, access, extension } tables). Mirrors kernel
-- ObjectModelRegistry.register: malformed rows, rows shadowing a built-in
-- template, rows outside /extensions/<extension>/ and KHR_interactivity rows
-- raise an error; nothing is shared between engine instances.
local PTR_OM_TYPES = {
  bool = true, int = true, float = true, float2 = true, float3 = true, float4 = true, float4x4 = true, ref = true
}
local function ptr_omTemplateToShape(template)
  if type(template) ~= "string" or template:sub(1, 1) ~= "/" or #template < 2 then
    error("Object Model template must start with \"/\": " .. tostring(template))
  end
  local out = {}
  for seg in (template:sub(2) .. "/"):gmatch("(.-)/") do
    if seg == "" then error("Object Model template has an empty segment: " .. template) end
    if seg:match("^%b{}$") or seg:match("^%b[]$") then seg = "#" end
    out[#out + 1] = seg
  end
  return "/" .. table.concat(out, "/")
end

function ptr_buildOmExtensions(rows)
  local out = {}
  for _, row in ipairs(rows or {}) do
    local ext = row.extension
    if type(ext) ~= "string" or ext == "" then
      error("Object Model row " .. tostring(row.template) .. " has no extension name")
    end
    if ext == "KHR_interactivity" then
      error("KHR_interactivity pointers are runtime-defined and cannot be registered")
    end
    if not PTR_OM_TYPES[row.type] then
      error("Object Model row " .. tostring(row.template) .. ": unsupported type " .. tostring(row.type))
    end
    if row.access ~= "rw" and row.access ~= "ro" then
      error("Object Model row " .. tostring(row.template) .. ': access must be "rw" or "ro"')
    end
    local shape = ptr_omTemplateToShape(row.template)
    if not shape:find("/extensions/" .. ext .. "/", 1, true) then
      error("Object Model row " .. row.template .. " must sit under /extensions/" .. ext .. "/")
    end
    if ptr_omByShape[shape] then
      error("Object Model row " .. row.template .. " shadows a built-in template")
    end
    if out[shape] and out[shape].extension ~= ext then
      error("Object Model row " .. row.template .. " is already registered by " .. out[shape].extension)
    end
    out[shape] = { shape = shape, type = row.type, access = row.access, extension = ext }
  end
  return out
end

local function ptr_lookupObjectModelPointer(resolved, omExt)
  local shape = ptr_omShape(resolved)
  return ptr_omByShape[shape] or (omExt and omExt[shape]) or nil
end

-- JS-like `cur?.[token]` walk over decoded JSON: all-digit tokens address a
-- 0-based array element; anything that cannot be indexed yields nil.
local function ptr_omStep(cur, tok)
  if type(cur) ~= "table" then return nil end
  if ptr_isIndexToken(tok) then return cur[tonumber(tok) + 1] end
  return cur[tok]
end

local function ptr_omWalk(gltf, tokens, count)
  local cur = gltf
  for i = 1, count or #tokens do cur = ptr_omStep(cur, tokens[i]) end
  return cur
end

local function ptr_omIndicesInRange(gltf, resolved)
  local tokens = ptr_splitTokens(resolved)
  local cur = gltf
  for i = 1, #tokens do
    local tok = tokens[i]
    if tok:sub(-7) == ".length" then return true end
    if ptr_isIndexToken(tok) then
      if tokens[i - 1] == "weights" then return true end
      if type(cur) ~= "table" or tonumber(tok) >= #cur then return false end
      cur = cur[tonumber(tok) + 1]
    else
      cur = ptr_omStep(cur, tok)
    end
  end
  return true
end

local PTR_OM_LIGHTS = "/extensions/KHR_lights_punctual/lights"
local PTR_OM_REF_TARGETS = {
  camera = "/cameras", mesh = "/meshes", skin = "/skins", material = "/materials",
  skeleton = "/nodes", light = PTR_OM_LIGHTS, scene = "/scenes"
}
local PTR_OM_REF_ARRAYS = { children = "/nodes", nodes = "/nodes", joints = "/nodes" }

local function ptr_omCollectionLength(gltf, collection)
  local cur = gltf
  for tok in collection:gmatch("[^/]+") do cur = ptr_omStep(cur, tok) end
  return type(cur) == "table" and #cur or 0
end

-- JS `${n}` for a JSON number.
local function ptr_omNumStr(n)
  if math.type(n) == "float" and n == math.floor(n) and n > -1e15 and n < 1e15 then
    return string.format("%d", n)
  end
  return tostring(n)
end

-- Value of a `ref`-typed template ("/collection/index" strings). Returns
-- (value, isValid); callers must have checked ptr_omIndicesInRange first.
local function ptr_resolveOmRef(gltf, resolved)
  local tokens = ptr_splitTokens(resolved)
  local last = tokens[#tokens]
  if last ~= nil and ptr_isIndexToken(last) then
    local target = PTR_OM_REF_ARRAYS[tokens[#tokens - 1]]
    if target ~= nil and #tokens > 2 then
      local cur = ptr_omWalk(gltf, tokens)
      if type(cur) ~= "number" or cur >= ptr_omCollectionLength(gltf, target) then
        return "", false
      end
      return target .. "/" .. ptr_omNumStr(cur), true
    end
    return "/" .. table.concat(tokens, "/"), true
  end
  if last == "parent" then
    local nodeIndex = tonumber(tokens[2])
    local nodes = (type(gltf) == "table" and type(gltf.nodes) == "table") and gltf.nodes or {}
    for i = 1, #nodes do
      local children = type(nodes[i]) == "table" and nodes[i].children
      if type(children) == "table" then
        for _, c in ipairs(children) do
          if c == nodeIndex then return "/nodes/" .. (i - 1), true end
        end
      end
    end
    return "", false
  end
  local target = PTR_OM_REF_TARGETS[last]
  if target == nil then return "", false end
  local cur = ptr_omWalk(gltf, tokens)
  if type(cur) ~= "number" or cur < 0 or cur >= ptr_omCollectionLength(gltf, target) then
    return "", false
  end
  return target .. "/" .. ptr_omNumStr(cur), true
end

-- Type-agnostic structural gate shared by pointer/get and pointer/set: the
-- matched table entry, or nil when unresolvable (no template / index out of
-- range / pointer under `extras`).
function ptr_resolveObjectModelEntry(gltf, resolved, omExt)
  if ptr_isExtrasPointer(resolved) then return nil end
  local entry = ptr_lookupObjectModelPointer(resolved, omExt)
  if not entry or not ptr_omIndicesInRange(gltf, resolved) then return nil end
  return entry
end

-- pointer/get gate (kernel gateObjectModelGet): the table entry, "extras"
-- (generic walk), or nil when unresolvable or the type differs from `sig`.
-- `/scene` may still be read as `int` (pinned Khronos corpus compatibility).
local function ptr_gateObjectModelGet(gltf, resolved, sig, omExt)
  if ptr_isExtrasPointer(resolved) then return "extras" end
  local entry = ptr_resolveObjectModelEntry(gltf, resolved, omExt)
  if entry and entry.shape == "/scene" and sig == "int" then return entry end
  if entry and entry.type == sig then return entry end
  return nil
end

-- A pointer addressing a property whose value is an index into a sibling
-- top-level collection resolves (when read with type "ref") to a reference
-- to that collection element.
local PTR_REF_COLLECTIONS = {
  mesh = "meshes", camera = "cameras", skin = "skins", material = "materials",
  scene = "scenes", node = "nodes", children = "nodes", parent = "nodes",
  nodes = "nodes", joints = "nodes", skeleton = "nodes", animations = "animations",
  meshes = "meshes", cameras = "cameras", skins = "skins", materials = "materials",
  scenes = "scenes", lights = "lights"
}

local function ptr_resolvePointerRef(gltf, resolved)
  local tokens = ptr_splitTokens(resolved)
  if #tokens == 0 then return "", false end
  local last = tokens[#tokens]
  local isIndex = last:match("^%d+$") ~= nil
  local propToken
  if isIndex then propToken = tokens[#tokens - 1] else propToken = last end
  local collection = PTR_REF_COLLECTIONS[propToken]
  if not collection then return "", false end
  local parentCount
  if isIndex then parentCount = #tokens - 2 else parentCount = #tokens - 1 end
  local current = gltf
  for i = 1, parentCount do
    if current == nil then return "", false end
    -- A parent token may itself be a 0-based glTF array index (e.g. the
    -- "0" in "/meshes/0/primitives/0/material") — step into it as a Lua
    -- 1-based table access, not a literal string-keyed lookup (which would
    -- silently miss and return nil for every such token, exactly the bug
    -- this comment is here to prevent regressing back to).
    local n = tokens[i]:match("^%d+$") and tonumber(tokens[i]) or nil
    if n ~= nil and type(current) == "table" then
      current = current[n + 1]
    else
      current = current[tokens[i]]
    end
  end
  if current == nil then return "", false end
  local raw
  if isIndex then
    local sub = current[propToken]
    if type(sub) == "table" then raw = sub[tonumber(last) + 1] end
  else
    raw = current[propToken]
  end
  if isIndex and raw ~= nil and type(raw) == "table" then
    return "/" .. table.concat(tokens, "/"), true
  end
  if type(raw) ~= "number" then
    return "", true
  end
  return "/" .. collection .. "/" .. tostring(math.floor(raw)), true
end

-- nodeIndex/meshIndex are 0-based-or-nil.
local function ptr_resolveWeightsLength(gltf, nodeIndex, meshIndex)
  if nodeIndex ~= nil then
    local meshNodeIndex = ptr_findMeshNodeIndex(gltf, nodeIndex)
    local meshNode = meshNodeIndex ~= nil and gltf.nodes[meshNodeIndex + 1] or nil
    local mesh = nil
    if meshNode and type(meshNode.mesh) == "number" then mesh = gltf.meshes[meshNode.mesh + 1] end
    if not mesh then return 0, false end
    local targetCount = ptr_getMeshTargetCount(mesh)
    if meshNode and type(meshNode.weights) == "table" then return #meshNode.weights, true end
    if type(mesh.weights) == "table" then return #mesh.weights, true end
    return targetCount, true
  end
  -- `/meshes/{}/weights` is not an Object Model pointer for this extension
  -- (only `/nodes/{}/weights`, resolved through the node's mesh).
  return 0, false
end

-- Returns (value, isValid). `value` may be nil (see the "invalid" callers
-- below, which all treat a nil value as isValid=false regardless).
-- glTF 2.1 core Object Model pointers: line-for-line port of
-- packages/kernel/src/object-model-21.ts (gating on asset.minVersion >= 2.1,
-- defaults, strict types, ref string forms). Globals are prefixed `om21_`.

local function om21_versionPart(s)
  if s == "0" then return 0 end
  if #s <= 9 and s:match("^[1-9]%d*$") then return tonumber(s) end
  return nil
end

function om21_parseVersion(text)
  if type(text) ~= "string" then return nil end
  local a, b = text:match("^(%d+)%.(%d+)$")
  if not a then return nil end
  local x, y = om21_versionPart(a), om21_versionPart(b)
  if x == nil or y == nil then return nil end
  return x, y
end

function om21_active(gltf)
  local asset = type(gltf) == "table" and gltf.asset
  local x, y = om21_parseVersion(type(asset) == "table" and asset.minVersion or nil)
  if x == nil then return false end
  return x > 2 or (x == 2 and y >= 1)
end

-- min(asset.version, 2.1); absent/unparseable/below 2.0 -> 2.0.
function om21_assetCapabilityVersion(gltf)
  local asset = type(gltf) == "table" and gltf.asset
  local x, y = om21_parseVersion(type(asset) == "table" and asset.version or nil)
  if x ~= nil and (x > 2 or (x == 2 and y >= 1)) then return 2, 1 end
  return 2, 0
end

local OM21_SHAPE_PARAMS = {
  { group = "box", prop = "size", type = "float3", def = { 1, 1, 1 } },
  { group = "capsule", prop = "height", type = "float", def = 1 },
  { group = "capsule", prop = "radiusBottom", type = "float", def = 0.5 },
  { group = "capsule", prop = "radiusTop", type = "float", def = 0.5 },
  { group = "cylinder", prop = "height", type = "float", def = 2 },
  { group = "cylinder", prop = "radiusBottom", type = "float", def = 0.5 },
  { group = "cylinder", prop = "radiusTop", type = "float", def = 0.5 },
  { group = "plane", prop = "sizeX", type = "float", def = nil },
  { group = "plane", prop = "sizeZ", type = "float", def = nil },
  { group = "sphere", prop = "radius", type = "float", def = 0.5 }
}

local OM21_BOUNDING = {
  translation = { type = "float3", def = { 0, 0, 0 } },
  rotation = { type = "float4", def = { 0, 0, 0, 1 } },
  scale = { type = "float3", def = { 1, 1, 1 } }
}

local function om21_isIndex(s) return s ~= nil and s:match("^%d+$") ~= nil end

-- Returns a parsed descriptor or nil.
local function om21_parse(resolved)
  local t = {}
  for tok in resolved:gmatch("[^/]+") do t[#t + 1] = tok end
  local a, b, c, d = t[1], t[2], t[3], t[4]
  if #t == 1 then
    if a == "externalAssets.length" or a == "files.length" or a == "shapes.length" then
      return { kind = "length", collection = a:sub(1, #a - 7) }
    end
    return nil
  end
  if #t == 2 and om21_isIndex(b) and (a == "externalAssets" or a == "files" or a == "shapes") then
    return { kind = "ref", collection = a, index = tonumber(b) }
  end
  if a == "nodes" and om21_isIndex(b) then
    if #t == 3 and c == "visible" then return { kind = "nodeVisible", node = tonumber(b) } end
    if #t == 3 and c == "externalAsset" then return { kind = "nodeExternalAsset", node = tonumber(b) } end
    if #t == 4 and c == "boundingVolume" and OM21_BOUNDING[d] then
      return { kind = "bounding", node = tonumber(b), prop = d }
    end
    return nil
  end
  if a == "materials" and om21_isIndex(b) and #t == 3 and c == "emissiveStrength" then
    return { kind = "emissiveStrength", material = tonumber(b) }
  end
  if a == "externalAssets" and om21_isIndex(b) and #t == 3 and c == "file" then
    return { kind = "externalAssetFile", index = tonumber(b) }
  end
  if a == "shapes" and om21_isIndex(b) and #t == 4 then
    for _, p in ipairs(OM21_SHAPE_PARAMS) do
      if p.group == c and p.prop == d then return { kind = "shape", shape = tonumber(b), param = p } end
    end
  end
  return nil
end

local function om21_infoOf(p)
  local k = p.kind
  if k == "nodeVisible" then return "bool", false end
  if k == "emissiveStrength" then return "float", false end
  if k == "bounding" then return OM21_BOUNDING[p.prop].type, false end
  if k == "shape" then return p.param.type, false end
  if k == "length" then return "int", true end
  return "ref", true
end

-- Returns (type, readOnly) or nil when `resolved` is not a 2.1 core pointer.
function om21_pointerInfo(resolved)
  local p = om21_parse(resolved)
  if not p then return nil end
  return om21_infoOf(p)
end

local function om21_isNumberArray(v, n)
  if type(v) ~= "table" or #v ~= n then return false end
  for i = 1, n do
    local x = v[i]
    if type(x) ~= "number" or x ~= x or x == math.huge or x == -math.huge then return false end
  end
  return true
end

local function om21_copy(arr)
  local out = {}
  for i = 1, #arr do out[i] = arr[i] end
  return out
end

local function om21_obj(v) return type(v) == "table" and v or nil end

-- Returns (type, readOnly, value, isValid), or nil when not a 2.1 pointer.
function om21_resolve(gltf, resolved)
  local p = om21_parse(resolved)
  if not p then return nil end
  local ty, ro = om21_infoOf(p)
  local function bad() return ty, ro, nil, false end
  local function ok(v) return ty, ro, v, true end
  local k = p.kind
  if type(gltf) ~= "table" then return bad() end
  -- only the promoted core properties are gated on minVersion >= 2.1
  if (k == "nodeVisible" or k == "emissiveStrength") and not om21_active(gltf) then return bad() end
  if k == "nodeVisible" then
    local node = om21_obj(gltf.nodes and gltf.nodes[p.node + 1])
    if not node then return bad() end
    if type(node.visible) == "boolean" then return ok(node.visible) end
    return ok(true)
  elseif k == "emissiveStrength" then
    local mat = om21_obj(gltf.materials and gltf.materials[p.material + 1])
    if not mat then return bad() end
    if type(mat.emissiveStrength) == "number" then return ok(mat.emissiveStrength) end
    return ok(1)
  elseif k == "bounding" then
    local node = om21_obj(gltf.nodes and gltf.nodes[p.node + 1])
    local bv = node and om21_obj(node.boundingVolume)
    if not bv then return bad() end
    local spec = OM21_BOUNDING[p.prop]
    local raw = bv[p.prop]
    if om21_isNumberArray(raw, #spec.def) then return ok(raw) end
    return ok(om21_copy(spec.def))
  elseif k == "shape" then
    local shape = om21_obj(gltf.shapes and gltf.shapes[p.shape + 1])
    if not shape or shape.type ~= p.param.group then return bad() end
    local grp = om21_obj(shape[p.param.group])
    local raw = grp and grp[p.param.prop]
    if p.param.type == "float3" then
      if om21_isNumberArray(raw, 3) then return ok(raw) end
      return ok(om21_copy(p.param.def))
    end
    if type(raw) == "number" then return ok(raw) end
    if p.param.def == nil then return bad() end
    return ok(p.param.def)
  elseif k == "length" then
    local arr = gltf[p.collection]
    -- absent array: invalid, same as the generic `/x.length` path
    if type(arr) == "table" then return ok(#arr) end
    return bad()
  elseif k == "ref" then
    local arr = gltf[p.collection]
    local el = type(arr) == "table" and arr[p.index + 1]
    if type(el) == "table" then return ok("/" .. p.collection .. "/" .. p.index) end
    return bad()
  elseif k == "externalAssetFile" then
    local el = om21_obj(gltf.externalAssets and gltf.externalAssets[p.index + 1])
    local f = el and el.file
    if not el or type(f) ~= "number" or f ~= math.floor(f) or not (gltf.files and gltf.files[f + 1]) then
      return bad()
    end
    return ok("/files/" .. math.floor(f))
  elseif k == "nodeExternalAsset" then
    local node = om21_obj(gltf.nodes and gltf.nodes[p.node + 1])
    if not node then return bad() end
    local ea = node.externalAsset
    if type(ea) == "number" and ea == math.floor(ea) then return ok("/externalAssets/" .. math.floor(ea)) end
    return ok("")
  end
  return bad()
end

local function ptr_resolvePointerValue(gltf, resolved)
  do
    local ty21, _, v21, valid21 = om21_resolve(gltf, resolved)
    if ty21 ~= nil then return v21, valid21 end
  end
  local tokens = ptr_splitTokens(resolved)
  local current = gltf
  local nodeIndex = nil
  local meshIndex = nil
  for i = 1, #tokens do
    local token = tokens[i]
    if current == nil then
      -- ObjectModel.adoc: `*.length` of an array that is not defined is 0,
      -- including the array of an extension object the asset lacks.
      if token:match("%.length$") and i >= 3 and tokens[i - 2] == "extensions" and i == #tokens then
        return 0, true
      end
      return nil, false
    end

    if token:match("%.length$") then
      local base = token:sub(1, #token - 7)
      if base == "weights" then
        return ptr_resolveWeightsLength(gltf, nodeIndex, meshIndex)
      end
      if current[base] == nil then return 0, type(current) == "table" end
      local next_ = current[base]
      local isArr = type(next_) == "table"
      if isArr then return #next_, true end
      return 0, false
    elseif (token == "matrix" or token == "globalMatrix") and nodeIndex ~= nil then
      if token == "matrix" then
        return ptr_computeLocalMatrix(gltf.nodes[nodeIndex + 1]), true
      end
      return ptr_computeGlobalMatrix(gltf, nodeIndex, {}), true
    elseif token == "[]" then
      return nil, false
    else
      -- ObjectModel.adoc: a node with a static `matrix` has translation = last
      -- column of the matrix; rotation and scale are undefined.
      if nodeIndex ~= nil and current == gltf.nodes[nodeIndex + 1] and ptr_hasStaticMatrix(current)
          and (token == "translation" or token == "rotation" or token == "scale") then
        if token == "translation" then
          return { current.matrix[13] + 0.0, current.matrix[14] + 0.0, current.matrix[15] + 0.0 }, true
        end
        return nil, false
      end
      if nodeIndex ~= nil and current == gltf.nodes[nodeIndex + 1] and current[token] == nil then
        if token == "translation" then return { 0, 0, 0 }, true end
        if token == "rotation" then return { 0, 0, 0, 1 }, true end
        if token == "scale" then return { 1, 1, 1 }, true end
      end

      local weightsHandled = false
      if token == "weights" then
        local nextToken = tokens[i + 1]
        local hasIndex = nextToken ~= nil and tonumber(nextToken) ~= nil
        if not hasIndex then return nil, false end
        if nodeIndex ~= nil then
          local meshNodeIndex = ptr_findMeshNodeIndex(gltf, nodeIndex)
          local meshNode = meshNodeIndex ~= nil and gltf.nodes[meshNodeIndex + 1] or nil
          local mesh = nil
          if meshNode and type(meshNode.mesh) == "number" then mesh = gltf.meshes[meshNode.mesh + 1] end
          if not mesh then return nil, false end
          local targetCount = ptr_getMeshTargetCount(mesh)
          if meshNode and type(meshNode.weights) == "table" then
            current = meshNode.weights
            weightsHandled = true
          elseif type(mesh.weights) == "table" then
            current = mesh.weights
            weightsHandled = true
          elseif targetCount > 0 then
            local w = {}
            for k = 1, targetCount do w[k] = 0.5 end
            current = w
            weightsHandled = true
          else
            return nil, false
          end
        elseif meshIndex ~= nil then
          -- `/meshes/{}/weights/N` is not a pointer of this extension: invalid.
          return nil, false
        end
      end

      if not weightsHandled then
        local index = tonumber(token)
        if index ~= nil and type(current) == "table" then
          if index < 0 or index >= #current then return nil, false end
          local next_ = current[index + 1]
          if next_ ~= nil then
            if type(gltf.nodes) == "table" and next_ == gltf.nodes[index + 1] then nodeIndex = index end
            if type(gltf.meshes) == "table" and next_ == gltf.meshes[index + 1] then meshIndex = index end
          end
          current = next_
        else
          if type(current) == "table" then
            current = current[token]
          else
            current = nil
          end
        end
      end
    end
  end
  return current, current ~= nil
end

local function ptr_setPointerValue(gltf, resolved, value)
  local tokens = ptr_splitTokens(resolved)
  local current = gltf
  local parent = nil
  local parentKey = nil
  local parentIsIndex = false
  local nodeIndex = nil
  local meshIndex = nil
  for i = 1, #tokens do
    local token = tokens[i]
    local isLast = (i == #tokens)
    if token:match("%.length$") or token == "globalMatrix" then
      return false
    end
    if token == "matrix" and isLast and nodeIndex ~= nil then
      gltf.nodes[nodeIndex + 1].matrix = value
      return true
    end
    -- Static-matrix node: translation writes the matrix's last column,
    -- rotation / scale are undefined pointers (ObjectModel.adoc).
    if isLast and nodeIndex ~= nil and current == gltf.nodes[nodeIndex + 1] and ptr_hasStaticMatrix(current)
        and (token == "translation" or token == "rotation" or token == "scale") then
      if token ~= "translation" or type(value) ~= "table" or #value ~= 3 then return false end
      local nxt = {}
      for k = 1, 16 do nxt[k] = current.matrix[k] + 0.0 end
      nxt[13], nxt[14], nxt[15] = value[1], value[2], value[3]
      current.matrix = nxt
      return true
    end
    local nextToken = tokens[i + 1]
    local nextIsIndex = nextToken ~= nil and tonumber(nextToken) ~= nil

    if token == "weights" then
      if not nextIsIndex then return false end
      if nodeIndex ~= nil then
        local meshNodeIndex = ptr_findMeshNodeIndex(gltf, nodeIndex)
        local meshNode = meshNodeIndex ~= nil and gltf.nodes[meshNodeIndex + 1] or nil
        local mesh = nil
        if meshNode and type(meshNode.mesh) == "number" then mesh = gltf.meshes[meshNode.mesh + 1] end
        if not mesh then return false end
        local targetCount = ptr_getMeshTargetCount(mesh)
        if targetCount == 0 then return false end
        if type(meshNode.weights) ~= "table" then
          if type(mesh.weights) == "table" then
            local copy = {}
            for k = 1, #mesh.weights do copy[k] = mesh.weights[k] end
            meshNode.weights = copy
          else
            local fill = {}
            for k = 1, targetCount do fill[k] = 0.5 end
            meshNode.weights = fill
          end
        end
        local nextWeights = {}
        for k = 1, targetCount do
          local num = tonumber(meshNode.weights[k])
          if num ~= nil and num == num and num ~= math.huge and num ~= -math.huge then
            nextWeights[k] = num
          else
            nextWeights[k] = 0
          end
        end
        meshNode.weights = nextWeights
        current = meshNode.weights
      elseif meshIndex ~= nil then
        local mesh = gltf.meshes[meshIndex + 1]
        if not mesh then return false end
        local targetCount = ptr_getMeshTargetCount(mesh)
        if targetCount == 0 then return false end
        if type(mesh.weights) ~= "table" then
          local fill = {}
          for k = 1, targetCount do fill[k] = 0.5 end
          mesh.weights = fill
        end
        local nextWeights = {}
        for k = 1, targetCount do
          local num = tonumber(mesh.weights[k])
          if num ~= nil and num == num and num ~= math.huge and num ~= -math.huge then
            nextWeights[k] = num
          else
            nextWeights[k] = 0
          end
        end
        mesh.weights = nextWeights
        current = mesh.weights
      else
        return false
      end
    else
      local index = tonumber(token)
      if index ~= nil then
        if type(current) ~= "table" then
          local next_ = {}
          if parent ~= nil and parentKey ~= nil then
            if parentIsIndex then parent[parentKey + 1] = next_ else parent[parentKey] = next_ end
          end
          current = next_
        end
        if isLast then
          current[index + 1] = value
        else
          if current[index + 1] == nil then current[index + 1] = {} end
          parent = current
          parentKey = index
          parentIsIndex = true
          current = current[index + 1]
          if type(gltf.nodes) == "table" and current == gltf.nodes[index + 1] then nodeIndex = index end
          if type(gltf.meshes) == "table" and current == gltf.meshes[index + 1] then meshIndex = index end
        end
      else
        if type(current) ~= "table" then
          local next_ = {}
          if parent ~= nil and parentKey ~= nil then
            if parentIsIndex then parent[parentKey + 1] = next_ else parent[parentKey] = next_ end
          end
          current = next_
        end
        if isLast then
          current[token] = value
        else
          if current[token] == nil then current[token] = {} end
          parent = current
          parentKey = token
          parentIsIndex = false
          current = current[token]
        end
      end
    end
  end
  return true
end

-- Substitutes evaluated template parameters into a "/nodes/[nodeIndex]/mesh"
-- -style pointer template. Returns nil on failure (an empty/invalid ref
-- param, or a ref param that doesn't chain onto the path built so far).
local function ptr_buildEffectivePointer(pointer, args)
  local segments = ptr_splitKeepEmpty(pointer)
  local out = {}
  for _, segment in ipairs(segments) do
    local first = segment:sub(1, 1)
    local last = segment:sub(-1)
    if first == "[" and last == "]" and #segment > 2 then
      local key = (ptr_decodeToken(segment:sub(2, -2)))
      local v = args[key]
      if v == nil then v = 0 end
      -- NOT plain `tostring(v)`: an "[intParam]" value arriving as Lua's
      -- FLOAT subtype (e.g. a literal graph constant — emit-lua forces
      -- every numeric literal to float, never integer, see its
      -- floatLiteral doc comment) stringifies with a trailing ".0"
      -- (`tostring(45.0) == "45.0"`), which then fails every downstream
      -- `"^%d+$"`-style digit-only pattern check in this file and
      -- effectively breaks the whole pointer (silently resolving to
      -- nothing, not merely a cosmetic difference). `%.0f` always yields
      -- clean digits for a finite integral value regardless of which of
      -- Lua's two number subtypes it happens to be.
      out[#out + 1] = string.format("%.0f", v)
    elseif first == "{" and last == "}" and #segment > 2 then
      local key = (ptr_decodeToken(segment:sub(2, -2)))
      local v = args[key]
      local ref
      if v == nil then ref = "" else ref = tostring(v) end
      if ref == "" then return nil end
      if ref:sub(1, 6) == "delay:" or ref:sub(1, 6) == "event:" then
        out[#out + 1] = ref
      else
        local slash = nil
        for pos = #ref, 1, -1 do
          if ref:sub(pos, pos) == "/" then
            slash = pos
            break
          end
        end
        if not slash then return nil end
        local prefix = ref:sub(1, slash - 1)
        local idx = ref:sub(slash + 1)
        if table.concat(out, "/") ~= prefix or idx:match("^%d+$") == nil then
          return nil
        end
        out[#out + 1] = idx
      end
    else
      out[#out + 1] = segment
    end
  end
  return table.concat(out, "/")
end

local function ptr_extractPointerParams(pointer)
  local params = {}
  local segments = ptr_splitKeepEmpty(pointer)
  for _, segment in ipairs(segments) do
    local first = segment:sub(1, 1)
    local last = segment:sub(-1)
    if first == "[" and last == "]" and #segment > 2 then
      params[#params + 1] = { name = (ptr_decodeToken(segment:sub(2, -2))), kind = "int" }
    elseif first == "{" and last == "}" and #segment > 2 then
      params[#params + 1] = { name = (ptr_decodeToken(segment:sub(2, -2))), kind = "ref" }
    end
  end
  return params
end

local PTR_VALUE_TYPE_LENGTHS = { float2 = 2, float3 = 3, float4 = 4, float2x2 = 4, float3x3 = 9, float4x4 = 16 }

local function ptr_valueMatchesType(value, t)
  if t == "bool" then return type(value) == "boolean" end
  if t == "int" then
    return type(value) == "number" and value == value and value ~= math.huge and value ~= -math.huge and math.floor(value) == value
  end
  if t == "float" then
    return type(value) == "number" and value == value and value ~= math.huge and value ~= -math.huge
  end
  local expected = PTR_VALUE_TYPE_LENGTHS[t]
  if expected ~= nil then
    if type(value) ~= "table" or #value ~= expected then return false end
    for i = 1, expected do
      local v = value[i]
      if type(v) ~= "number" or v ~= v or v == math.huge or v == -math.huge then return false end
    end
    return true
  end
  return false
end

-- Type-default raw value (spec "Custom Variable Types": NaN for every float
-- component, false, 0, null reference). Mirrors kernel value.ts defaultValue.
local function ptr_defaultRaw(t)
  local nan = 0 / 0
  if t == "bool" then return false end
  if t == "int" then return 0 end
  if t == "float" then return nan end
  if t == "float2" then return { nan, nan } end
  if t == "float3" then return { nan, nan, nan } end
  if t == "float4" then return { nan, nan, nan, nan } end
  local n = ({ float2x2 = 4, float3x3 = 9, float4x4 = 16 })[t]
  if n then
    local out = {}
    for i = 1, n do out[i] = nan end
    return out
  end
  if t == "ref" then return "" end
  return nil
end

-- Mirrors kernel pointer-write.ts (isReadOnlyPointer / propertyAcceptsSignature
-- / canWritePointer): spec pointer/set + pointer/interpolate step 4.
local function ptr_isReadOnlyPointer(resolved)
  local ty21, ro21 = om21_pointerInfo(resolved)
  if ty21 ~= nil and ro21 then return true end
  if resolved:find("/extensions/KHR_interactivity/", 1, true) then return true end
  local last = ""
  for tok in resolved:gmatch("[^/]+") do last = tok end
  return last:match("%.length$") ~= nil or last == "globalMatrix"
end

local function ptr_propertyAcceptsSignature(current, sig)
  if type(current) == "boolean" then return sig == "bool" end
  if type(current) == "number" then return sig == "int" or sig == "float" end
  if type(current) == "table" then
    local n = #current
    if n == 2 then return sig == "float2" end
    if n == 3 then return sig == "float3" end
    if n == 4 then return sig == "float4" or sig == "float2x2" end
    if n == 9 then return sig == "float3x3" end
    if n == 16 then return sig == "float4x4" end
  end
  return false
end

local PTR_OPTIONAL_PARENT = {
  pbrMetallicRoughness = true, weights = true, translation = true, rotation = true, scale = true, extras = true
}

local function ptr_canWritePointer(gltf, resolved, sig, omExt)
  if ptr_isReadOnlyPointer(resolved) then return false end
  -- glTF 2.1 core pointers: strict declared type, must resolve (gating).
  local ty21 = om21_pointerInfo(resolved)
  if ty21 ~= nil then
    local _, _, _, valid21 = om21_resolve(gltf, resolved)
    return valid21 and ty21 == sig
  end
  -- Object Model table: must match a template, address existing array
  -- elements, be mutable and have exactly the configured type (`extras`
  -- pointers are left to the generic walk below).
  if not ptr_isExtrasPointer(resolved) then
    local entry = ptr_resolveObjectModelEntry(gltf, resolved, omExt)
    if not entry or entry.access ~= "rw" or entry.type ~= sig then return false end
  end
  -- ObjectModel.adoc: with a static `matrix`, a node's rotation and scale pointers are undefined.
  do
    local nIdx, trsTok = resolved:match("^/nodes/(%d+)/(%a+)$")
    if nIdx and (trsTok == "rotation" or trsTok == "scale") and gltf and ptr_hasStaticMatrix(gltf.nodes and gltf.nodes[tonumber(nIdx) + 1]) then
      return false
    end
  end
  local raw = {}
  for tok in resolved:gmatch("[^/]+") do raw[#raw + 1] = tok end
  for k = 1, #raw - 1 do
    local prefix = "/" .. table.concat(raw, "/", 1, k)
    local parent = raw[k]
    local optional = PTR_OPTIONAL_PARENT[parent] or parent == "extensions" or raw[k - 1] == "extensions"
    local _, isValid = ptr_resolvePointerValue(gltf, prefix)
    if not isValid and not optional then return false end
  end
  local cur, curValid = ptr_resolvePointerValue(gltf, resolved)
  if curValid and not ptr_propertyAcceptsSignature(cur, sig) then return false end
  return true
end

-- Extensions this runtime implements; used by the asset/extensions/{name}/
-- enabled capability pointer (KHR_interactivity §4.2.1).
local PTR_SUPPORTED_EXTENSIONS = {
  KHR_interactivity = true, KHR_node_visibility = true, KHR_node_selectability = true,
  KHR_node_hoverability = true, KHR_animation_pointer = true, KHR_lights_punctual = true
}

-- Runtime limits reported through /extensions/KHR_interactivity/limits/* (§4.2.2).
local PTR_RUNTIME_LIMITS = {
  maxActiveAnimations = 32, maxActiveDelays = 64,
  maxActivePropertyInterpolations = 64, maxActiveVariableInterpolations = 64
}

local PTR_ANIM_PROPS = { isPlaying = true, minTime = true, maxTime = true, playhead = true, virtualPlayhead = true }

-- Returns (value, isValid) when `resolved` is a recognized virtual pointer,
-- or plain `nil` (single value) when it isn't — callers must check the
-- FIRST return value for nil-ness to distinguish "not virtual, keep going"
-- from a matched-but-invalid result (whose value is always a real
-- defaultRaw(t), never nil).
local function ptr_resolveVirtualPointer(host, resolved, t)
  -- Spec "Active Camera State" (kernel active-camera.ts): always valid,
  -- read-only, NaN where unavailable.
  local camPath = resolved:match("^/extensions/KHR_interactivity/activeCamera/(.+)$")
  if camPath then
    local nan = 0 / 0
    local ctype, cvalue
    if camPath == "position" then
      ctype = "float3"
      cvalue = host.activeCameraPosition or { nan, nan, nan }
    elseif camPath == "rotation" then
      ctype = "float4"
      cvalue = host.activeCameraRotation or { nan, nan, nan, nan }
    else
      local kind, prop = camPath:match("^(%a+)/(%w+)$")
      local allowed
      if kind == "perspective" then
        allowed = { aspectRatio = true, yfov = true, znear = true, zfar = true }
      elseif kind == "orthographic" then
        allowed = { xmag = true, ymag = true, znear = true, zfar = true }
      end
      if allowed and allowed[prop] then
        ctype = "float"
        local proj = host.activeCameraProjection
        if proj and proj.type == kind then cvalue = proj[prop] else cvalue = nan end
      end
    end
    if ctype then
      if t ~= ctype then return ptr_defaultRaw(t), false end
      if type(cvalue) == "table" then
        local copy = {}
        for i = 1, #cvalue do copy[i] = cvalue[i] end
        cvalue = copy
      end
      return cvalue, true
    end
  end
  if resolved == "/extensions/KHR_interactivity/asset/majorVersion" or resolved == "/extensions/KHR_interactivity/asset/minorVersion" then
    if t ~= "int" then return ptr_defaultRaw(t), false end
    local major, minor = om21_assetCapabilityVersion(host.gltf)
    if resolved:match("majorVersion$") then return major, true end
    return minor, true
  end
  local extName = resolved:match("^/extensions/KHR_interactivity/asset/extensions/([^/]+)/enabled$")
  if extName then
    if t ~= "bool" then return ptr_defaultRaw(t), false end
    local used = host.gltf and host.gltf.extensionsUsed
    local isUsed = false
    if type(used) == "table" then
      for _, u in ipairs(used) do
        if u == extName then isUsed = true break end
      end
    end
    local enabled = false
    if PTR_SUPPORTED_EXTENSIONS[extName] and (extName == "KHR_interactivity" or isUsed) then
      enabled = true
    end
    -- Spec "Asset Capabilities": only used+supported extensions exist.
    if not enabled then return ptr_defaultRaw(t), false end
    return true, true
  end
  local limitName = resolved:match("^/extensions/KHR_interactivity/limits/([^/]+)$")
  if limitName then
    local limit = PTR_RUNTIME_LIMITS[limitName]
    if limit == nil or t ~= "int" then return ptr_defaultRaw(t), false end
    return limit, true
  end
  local animIndexStr, prop = resolved:match("^/animations/(%d+)/extensions/KHR_interactivity/(.+)$")
  if animIndexStr and PTR_ANIM_PROPS[prop] then
    local index = tonumber(animIndexStr)
    local animation = host.gltf and host.gltf.animations and host.gltf.animations[index + 1]
    if not animation then return ptr_defaultRaw(t), false end
    if prop == "isPlaying" then
      if t ~= "bool" then return ptr_defaultRaw(t), false end
      return host.isAnimationPlaying(index), true
    end
    if t ~= "float" then return ptr_defaultRaw(t), false end
    if prop == "minTime" or prop == "maxTime" then
      local minV, maxV = anim_getAnimationTimeRange(host, index)
      if prop == "minTime" then return minV, true end
      return maxV, true
    end
    local state = host.getAnimationPlayhead(index)
    if prop == "playhead" then return state.playhead, true end
    return state.virtualPlayhead, true
  end
  return nil
end

function ptr_ptrGet(host, pointer, args, t)
  if not host.gltf then
    return ptr_defaultRaw(t), false
  end
  local params = ptr_extractPointerParams(pointer)
  for _, p in ipairs(params) do
    if p.kind == "int" then
      local num = tonumber(args[p.name])
      if num == nil or num ~= num or num == math.huge or num == -math.huge or num < 0 then
        return ptr_defaultRaw(t), false
      end
    end
  end
  -- Runtime reference validation pointers resolve against runtime state,
  -- not the glTF asset (KHR_interactivity Delay/Event References).
  if pointer:match("^/extensions/KHR_interactivity/delays/{[^}]+}$") then
    local ref = ""
    for _, v in pairs(args) do ref = tostring(v) break end
    if t == "ref" and host.isDelayActive(ref) then
      return ref, true
    end
    return ptr_defaultRaw(t), false
  end
  if pointer:match("^/extensions/KHR_interactivity/events/{[^}]+}$") then
    local ref = ""
    for _, v in pairs(args) do ref = tostring(v) break end
    if t == "ref" and ref:sub(1, 6) == "event:" then
      return ref, true
    end
    return ptr_defaultRaw(t), false
  end
  local resolved = ptr_buildEffectivePointer(pointer, args)
  if resolved == nil then
    return ptr_defaultRaw(t), false
  end
  local vv, vIsValid = ptr_resolveVirtualPointer(host, resolved, t)
  if vv ~= nil then
    return vv, vIsValid
  end
  do
    local ty21, _, v21, valid21 = om21_resolve(host.gltf, resolved)
    if ty21 ~= nil then
      if not valid21 or ty21 ~= t then return ptr_defaultRaw(t), false end
      return v21, true
    end
  end
  local gate = ptr_gateObjectModelGet(host.gltf, resolved, t, host.objectModelExtensions)
  if gate == nil then
    return ptr_defaultRaw(t), false
  end
  if t == "ref" then
    if gate == "extras" then return ptr_resolvePointerRef(host.gltf, resolved) end
    return ptr_resolveOmRef(host.gltf, resolved)
  end
  local value, isValid = ptr_resolvePointerValue(host.gltf, resolved)
  if not isValid or not ptr_valueMatchesType(value, t) then
    return ptr_defaultRaw(t), false
  end
  return value, true
end

function ptr_ptrSet(host, pointer, args, t, value)
  if not host.gltf then return false end
  if not ptr_valueMatchesType(value, t) then return false end
  local params = ptr_extractPointerParams(pointer)
  for _, p in ipairs(params) do
    if p.kind == "int" then
      local num = tonumber(args[p.name])
      if num == nil or num ~= num or num == math.huge or num == -math.huge or num < 0 then
        return false
      end
    else
      local s = args[p.name]
      if s == nil or tostring(s) == "" then return false end
    end
  end
  local resolved = ptr_buildEffectivePointer(pointer, args)
  if resolved == nil then return false end
  -- Spec pointer/set step 4 (kernel pointer-write.ts canWritePointer).
  if not ptr_canWritePointer(host.gltf, resolved, t, host.objectModelExtensions) then return false end
  local ok = ptr_setPointerValue(host.gltf, resolved, value)
  if ok then
    -- Spec pointer/set step 5: kill any in-flight pointer/interpolate
    -- targeting this same fully-resolved pointer string — the same one
    -- ptr_ptrInterpPrepare keys its scheduler table entries on — so its
    -- done flow never fires. Not called on a failed/rejected set, or by
    -- ptr_writePointerRaw (the scheduler's OWN interpolation-tick writes,
    -- which must never self-kill).
    if host.killPointerInterp then host.killPointerInterp(resolved) end
    if host.onPointerSet then host.onPointerSet(resolved, value) end
  end
  return ok
end

-- Writes an already-resolved (no template substitution needed) pointer path
-- straight into the document — used by the scheduler's `setPointer` effect.
function ptr_writePointerRaw(gltf, resolvedPointer, value)
  return ptr_setPointerValue(gltf, resolvedPointer, value)
end

-- Resolves + validates a pointer/interpolate target exactly like
-- interpreter.ts's handlePointerInterpolate: build the effective pointer,
-- reject invalid/negative int params or empty ref params, then read+
-- validate the CURRENT value against the configured type (virtual pointers
-- are never interpolation targets). Returns nil on failure.
function ptr_ptrInterpPrepare(host, pointer, args, t)
  if not host.gltf then return nil end
  local params = ptr_extractPointerParams(pointer)
  for _, p in ipairs(params) do
    if p.kind == "int" then
      local num = tonumber(args[p.name])
      if num == nil or num ~= num or num == math.huge or num == -math.huge or num < 0 then
        return nil
      end
    else
      local s = args[p.name]
      if s == nil or tostring(s) == "" then return nil end
    end
  end
  local resolved = ptr_buildEffectivePointer(pointer, args)
  if resolved == nil then return nil end
  local value, isValid = ptr_resolvePointerValue(host.gltf, resolved)
  if not isValid or not ptr_valueMatchesType(value, t) or ptr_isReadOnlyPointer(resolved)
    or not ptr_canWritePointer(host.gltf, resolved, t, host.objectModelExtensions) then return nil end
  local startValue
  if type(value) == "table" then
    startValue = {}
    for i = 1, #value do startValue[i] = value[i] + 0.0 end
  else
    startValue = { value + 0.0 }
  end
  return { resolved = resolved, startValue = startValue }
end
