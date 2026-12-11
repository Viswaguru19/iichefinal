'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { X, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { indexPortalDocument } from '@/lib/portal-document-index';
import { eventEndFromDay, istDayKey } from '@/lib/portal-date';
import EventDateTimeFields, { toLocalDateTimeValue } from '@/components/events/EventDateTimeFields';

interface EditEventModalProps {
    event: any;
    onClose: () => void;
    onSuccess: () => void;
    resubmitToStatus?: string | null;
}

export default function EditEventModal({ event, onClose, onSuccess, resubmitToStatus = null }: EditEventModalProps) {
    const [formData, setFormData] = useState({
        title: event.title || '',
        description: event.description || '',
        date: toLocalDateTimeValue(event.date || event.event_date),
        location: event.location || '',
        budget: event.budget || '',
    });
    const [lastDay, setLastDay] = useState(istDayKey(event.end_date));
    const [editNotes, setEditNotes] = useState('');
    const [newDocuments, setNewDocuments] = useState<File[]>([]);
    const [loading, setLoading] = useState(false);
    const supabase = createClient();

    async function handleSave() {
        if (!editNotes.trim()) {
            toast.error('Please provide notes about your changes');
            return;
        }

        const firstDay = formData.date.slice(0, 10);
        if (lastDay && firstDay && lastDay < firstDay) {
            toast.error('The last day has to be on or after the first day.');
            return;
        }
        const endDate = lastDay && firstDay && lastDay > firstDay ? eventEndFromDay(lastDay) : null;
        const when = formData.date ? new Date(formData.date).toISOString() : null;

        setLoading(true);
        try {
            const { data: { user } } = await supabase.auth.getUser();

            // Build edit history entry
            const changes: any = {};
            if (istDayKey(endDate) !== istDayKey(event.end_date)) changes.end_date = { from: event.end_date || null, to: endDate };
            if (formData.title !== event.title) changes.title = { from: event.title, to: formData.title };
            if (formData.description !== event.description) changes.description = { from: event.description, to: formData.description };
            if (when !== (event.date ? new Date(event.date).toISOString() : null)) changes.date = { from: event.date, to: when };
            if (formData.location !== event.location) changes.location = { from: event.location, to: formData.location };
            if (formData.budget !== event.budget) changes.budget = { from: event.budget, to: formData.budget };

            const historyEntry = {
                timestamp: new Date().toISOString(),
                edited_by: user?.id,
                notes: editNotes,
                changes
            };

            // Get existing history
            const { data: currentEvent } = await supabase
                .from('events')
                .select('edit_history')
                .eq('id', event.id)
                .single();

            const existingHistory = currentEvent?.edit_history || [];
            const newHistory = [...existingHistory, historyEntry];

            const uploadedDocs: any[] = [];
            if (newDocuments.length > 0) {
                for (const file of newDocuments) {
                    const fileName = `${Date.now()}_${file.name}`;
                    const { error: uploadError } = await supabase.storage
                        .from('event-documents')
                        .upload(fileName, file);
                    if (uploadError) throw uploadError;
                    const { data: { publicUrl } } = supabase.storage
                        .from('event-documents')
                        .getPublicUrl(fileName);
                    uploadedDocs.push({
                        name: file.name,
                        url: publicUrl,
                        uploaded_at: new Date().toISOString(),
                        uploaded_by: user?.id,
                    });
                }
            }
            const existingDocs = Array.isArray(event.documents) ? event.documents : [];
            const mergedDocs = [...existingDocs, ...uploadedDocs];

            // Update event
            const { error } = await supabase
                .from('events')
                .update({
                    ...formData,
                    date: when,
                    event_date: when,
                    end_date: endDate,
                    edit_history: newHistory,
                    last_edited_by: user?.id,
                    last_edited_at: new Date().toISOString(),
                    documents: mergedDocs,
                    ...(resubmitToStatus ? { status: resubmitToStatus } : {})
                })
                .eq('id', event.id);

            if (error) throw error;

            for (const d of uploadedDocs) {
              void indexPortalDocument(supabase, {
                title: d.name || 'Proposal document',
                fileUrl: d.url,
                sourceKey: `event_doc:${event.id}:${String(d.url).slice(0, 180)}`,
                documentType: 'proposal',
                committeeId: event.committee_id,
                eventId: event.id,
                uploadedBy: user?.id,
                metadata: { kind: 'event_proposal', event_title: event.title },
              });
            }

            toast.success('Event updated successfully');
            onSuccess();
            onClose();
        } catch (error: any) {
            toast.error(error.message);
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-center mb-6">
                    <h2 className="text-2xl font-bold text-gray-900">Review & Edit Event</h2>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
                        <X className="w-6 h-6" />
                    </button>
                </div>

                <div className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Title</label>
                        <input
                            type="text"
                            value={formData.title}
                            onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                            className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                        />
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                        <textarea
                            value={formData.description}
                            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                            rows={4}
                            className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                        />
                    </div>

                    <div className="grid sm:grid-cols-3 gap-4">
                        <EventDateTimeFields
                            value={formData.date}
                            onChange={(date) => setFormData({ ...formData, date })}
                            inputClassName="w-full px-4 py-2 border border-gray-300 rounded-lg"
                            labelClassName="block text-sm font-medium text-gray-700 mb-1"
                        />
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Last day (multi-day events)</label>
                            <input
                                type="date"
                                value={lastDay}
                                min={formData.date ? formData.date.slice(0, 10) : undefined}
                                onChange={(e) => setLastDay(e.target.value)}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Location</label>
                        <input
                            type="text"
                            value={formData.location}
                            onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                            className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                        />
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Budget (₹)</label>
                        <input
                            type="number"
                            value={formData.budget}
                            onChange={(e) => setFormData({ ...formData, budget: e.target.value })}
                            className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                        />
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                            Edit Notes <span className="text-red-500">*</span>
                        </label>
                        <textarea
                            value={editNotes}
                            onChange={(e) => setEditNotes(e.target.value)}
                            rows={3}
                            required
                            placeholder="Explain what changes you made and why..."
                            className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                        />
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                            Add Supporting Documents (Optional)
                        </label>
                        <input
                            type="file"
                            multiple
                            accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png"
                            onChange={(e) => {
                                const picked = Array.from(e.target.files || []);
                                if (picked.length === 0) return;
                                setNewDocuments((prev) => {
                                    const byKey = new Map<string, File>();
                                    [...prev, ...picked].forEach((f) => byKey.set(`${f.name}-${f.size}-${f.lastModified}`, f));
                                    return Array.from(byKey.values());
                                });
                                e.currentTarget.value = '';
                            }}
                            className="w-full px-4 py-2 border border-gray-300 rounded-lg"
                        />
                        {newDocuments.length > 0 && (
                            <div className="mt-2 space-y-1">
                                {newDocuments.map((f, i) => (
                                    <div key={`${f.name}-${i}`} className="text-xs text-gray-600">+ {f.name}</div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex gap-3 mt-6">
                    <button
                        onClick={handleSave}
                        disabled={loading || !editNotes.trim()}
                        className="flex-1 flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                    >
                        <Save className="w-4 h-4" />
                        {loading ? 'Saving...' : 'Save Changes'}
                    </button>
                    <button
                        onClick={onClose}
                        className="flex-1 bg-gray-200 text-gray-900 px-4 py-2 rounded-lg hover:bg-gray-300"
                    >
                        Cancel
                    </button>
                </div>
            </div>
        </div>
    );
}
