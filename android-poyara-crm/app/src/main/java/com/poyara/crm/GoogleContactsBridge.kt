package com.poyara.crm

import android.content.Context

/**
 * Disabled by design for strict personal phonebook isolation.
 * Poyara CRM contacts NEVER write to Google Contacts and personal phone contacts
 * NEVER mix into Poyara CRM. Team sync happens through the Poyara PWA server and .poyara.json bundles.
 */
@Suppress("UNUSED_PARAMETER")
internal class GoogleContactsBridge(private val context: Context, private val db: CrmDb) {
    companion object {
        const val PREFS = "poyara_google_contacts"
    }

    internal data class Result(val imported: Int, val uploaded: Int, val skipped: Int)

    fun sync(accountName: String): Result = Result(imported = 0, uploaded = 0, skipped = 0)
}
