import PortalName from '@/components/PortalName';
import Link from 'next/link';

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16 items-center">
            <Link href="/" className="text-2xl font-bold text-blue-600"><PortalName /></Link>
            <div className="flex gap-4">
              <Link href="/committees" className="text-gray-700 hover:text-blue-600">Wings</Link>
              <Link href="/events" className="text-gray-700 hover:text-blue-600">Events</Link>
              <Link href="/kickoff" className="text-gray-700 hover:text-blue-600">Kickoff</Link>
              <Link href="/login" className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700">Login</Link>
            </div>
          </div>
        </div>
      </nav>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <h1 className="text-4xl font-bold text-gray-900 mb-8">About <PortalName /></h1>

        <div className="bg-white rounded-xl shadow-lg p-8 mb-8">
          <h2 className="text-2xl font-bold text-gray-900 mb-4">Who We Are</h2>
          <p className="text-gray-600 mb-4">
            AIChE and IIChE AVVU SC at Amrita Vishwa Vidyapeetham, Coimbatore is a joint student chapter.
            Office bearers of AIChE and IIChE are the President, Vice President, Secretary, and Treasurer.
          </p>
          <p className="text-gray-600">
            The wings organize technical events, workshops, industry connects, and communications
            for the chapter.
          </p>
        </div>

        <div className="bg-white rounded-xl shadow-lg p-8 mb-8">
          <h2 className="text-2xl font-bold text-gray-900 mb-4">Our Mission</h2>
          <ul className="list-disc list-inside space-y-2 text-gray-600">
            <li>Foster technical excellence in chemical engineering</li>
            <li>Provide networking opportunities with industry professionals</li>
            <li>Organize educational and cultural events</li>
            <li>Build a strong community of chemical engineers</li>
            <li>Promote innovation and research</li>
          </ul>
        </div>

        <div className="bg-white rounded-xl shadow-lg p-8">
          <h2 className="text-2xl font-bold text-gray-900 mb-4">Our Wings</h2>
          <div className="grid md:grid-cols-2 gap-4">
            {[
              'Multimedia and Content Creation Wing',
              'Public Relations and Human Resources Wing',
              'Research and Development Wing',
              'Event and Logistics Wing',
              'K-12 and Industrial Relations Wing',
              'Documentation and Communications Wing',
              'Web Development Wing',
              'Liaison',
            ].map((wing) => (
              <div key={wing} className="border-l-4 border-blue-500 pl-4">
                <h3 className="font-bold text-gray-900">{wing}</h3>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
