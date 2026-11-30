package com.aharane.studio.features.commands

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A saved workflow must come back from the editor exactly as it went in, apart from the fields
 * the person actually edited. Runs on the emulator because it needs Android's real org.json.
 */
class VisualNodeRoundTripTest {
    private fun nodeJson(type: String, config: JSONObject) = JSONObject()
        .put("id", "node-1").put("type", type).put("x", 120.0).put("y", 240.0).put("config", config)

    @Test
    fun untouchedStructuredConfigurationIsWrittenBackWithItsOriginalTypes() {
        val config = JSONObject()
            .put("text", "hello")
            .put("count", 5)
            .put("flag", true)
            .put("empty", JSONObject.NULL)
            .put("record", JSONObject().put("title", "A").put("nested", JSONObject().put("deep", JSONArray().put(1).put(2))))
            .put("rows", JSONArray().put(JSONObject().put("name", "x")).put(JSONObject().put("name", "y")))
        val written = VisualNode.fromJson(nodeJson("future.node", config)).toJson().getJSONObject("config")

        assertEquals("hello", written.getString("text"))
        assertEquals(5, written.getInt("count"))
        assertEquals(true, written.getBoolean("flag"))
        assertTrue(written.isNull("empty"))
        assertEquals(2, written.getJSONObject("record").getJSONObject("nested").getJSONArray("deep").getInt(1))
        assertEquals("y", written.getJSONArray("rows").getJSONObject(1).getString("name"))
        assertTrue("A record must stay a record, not become text", written.get("record") is JSONObject)
        assertTrue("A list of records must stay a list", written.get("rows") is JSONArray)
    }

    @Test
    fun editingOneFieldChangesOnlyThatField() {
        val config = JSONObject().put("text", "old").put("record", JSONObject().put("keep", "me")).put("count", 7)
        val node = VisualNode.fromJson(nodeJson("message.sendText", config))
        val edited = node.copy(config = node.config + ("text" to "new"))
        val written = edited.toJson().getJSONObject("config")

        assertEquals("new", written.getString("text"))
        assertEquals("me", written.getJSONObject("record").getString("keep"))
        assertEquals(7, written.getInt("count"))
    }

    @Test
    fun anUnknownNodeTypeKeepsItsIdentityPositionAndConfiguration() {
        val node = VisualNode.fromJson(nodeJson("removed.in.a.later.library", JSONObject().put("setting", "value")))
        val written = node.toJson()

        assertEquals("removed.in.a.later.library", written.getString("type"))
        assertEquals("node-1", written.getString("id"))
        assertEquals(120.0, written.getDouble("x"), 0.001)
        assertEquals(240.0, written.getDouble("y"), 0.001)
        assertEquals("value", written.getJSONObject("config").getString("setting"))
    }

    @Test
    fun aListThatIsEditedIsWrittenAsAListOfItsTrimmedEntries() {
        val config = JSONObject().put("aliases", JSONArray().put("a").put("b"))
        val node = VisualNode.fromJson(nodeJson("trigger.command", config))
        val written = node.copy(config = node.config + ("aliases" to "x, y ,z")).toJson().getJSONObject("config").getJSONArray("aliases")

        assertEquals(3, written.length())
        assertEquals("y", written.getString(1))
    }
}
