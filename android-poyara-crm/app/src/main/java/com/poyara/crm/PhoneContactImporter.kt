package com.poyara.crm

import android.content.Context

internal data class PhoneContactCandidate(
    val systemId: Long,
    val displayName: String,
    val phones: List<String>
)

/**
 * Strict personal phonebook isolation: reading or importing system contacts is disabled.
 * Pure `selectNew` helper is preserved for unit-test compatibility.
 */
@Suppress("UNUSED_PARAMETER")
internal object PhoneContactImporter {
    fun read(context: Context): List<PhoneContactCandidate> = emptyList()

    fun selectNew(
        candidates: List<PhoneContactCandidate>,
        selectedIds: Set<Long>,
        existing: List<ContactEntry>
    ): List<PhoneContactCandidate> {
        val knownNumbers = existing.flatMap { listOf(it.phone) + it.extraPhones }
            .map(::normalizePhone).toMutableSet()
        return candidates.filter { it.systemId in selectedIds }
            .mapNotNull { candidate ->
                val unique = candidate.phones.map(::normalizePhone)
                    .filter { it.isNotBlank() && it !in knownNumbers }.distinct()
                if (unique.isEmpty()) null
                else {
                    knownNumbers.addAll(unique)
                    candidate.copy(phones = unique)
                }
            }
    }

    fun import(context: Context, selected: List<PhoneContactCandidate>): Int = 0
}
