<script lang="ts">
	import TheSplash from '$lib/components/home/Splash.svelte';
	// import data from '$data/sections.json';
	import TheSensoryDesign from '$lib/components/home/SectionSensoryDesign.svelte';
	import TheStreams from './services/SectionStreams.svelte';
	import TheWhy from '$lib/components/home/SectionWhy.svelte';
	import TheHow from '$lib/components/home/SectionHow.svelte';
	import TheWhere from '$lib/components/home/SectionWhere.svelte';
	import TheFeaturedProjects from '$lib/components/home/SectionFeaturedProjects.svelte';
</script>

<svelte:head>
	<title>Lighting & Sensory Design Consultancy Dubai | emittiv</title>
	<meta
		name="description"
		content="Sensory design consultancy in Dubai. emittiv brings theatrical expertise to lighting, video, sound and scent design for hospitality and commercial environments."
	/>
	<link rel="canonical" href="https://www.emittiv.com/" />
	<meta name="robots" content="index,follow" />

	<!-- Open Graph -->
	<meta property="og:type" content="website" />
	<meta property="og:title" content="Lighting & Sensory Design Consultancy Dubai | emittiv" />
	<meta
		property="og:description"
		content="Sensory design consultancy in Dubai. emittiv brings theatrical expertise to lighting, video, sound and scent design for hospitality and commercial environments."
	/>
	<meta property="og:image" content="https://www.emittiv.com/img/og-default.png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:url" content="https://www.emittiv.com/" />
	<meta property="og:site_name" content="emittiv" />
	<meta property="og:locale" content="en_AE" />

	<!-- Twitter Card -->
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="Lighting & Sensory Design Consultancy Dubai | emittiv" />
	<meta
		name="twitter:description"
		content="Transform spaces with multisensory design. Theatrical expertise for hospitality, retail and commercial environments."
	/>
	<meta name="twitter:image" content="https://www.emittiv.com/img/og-default.png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />

	<!-- Schema.org JSON-LD -->
	{@html '<scr' +
		'ipt type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","@id":"https://www.emittiv.com/#organization","name":"emittiv","legalName":"emittiv llc-fz","foundingDate":"2022","url":"https://www.emittiv.com","logo":{"@type":"ImageObject","url":"https://www.emittiv.com/img/logo_strap.svg"},"description":"Sensory design consultancy specializing in lighting, video, sound, scent, control and content for the built environment","address":{"@type":"PostalAddress","addressLocality":"Dubai","addressRegion":"Dubai","addressCountry":"AE"},"contactPoint":{"@type":"ContactPoint","telephone":"+971585855569","email":"hello@emittiv.com","contactType":"customer service"},"sameAs":["https://www.facebook.com/emittiv","https://www.linkedin.com/company/emittiv/","https://www.instagram.com/emittiv","https://twitter.com/emittiv"]},{"@type":"LocalBusiness","@id":"https://www.emittiv.com/#localbusiness","name":"emittiv","image":"https://www.emittiv.com/img/logo_strap.svg","url":"https://www.emittiv.com","telephone":"+971585855569","email":"hello@emittiv.com","address":{"@type":"PostalAddress","streetAddress":"Dubai South","addressLocality":"Dubai","addressRegion":"Dubai","addressCountry":"AE"},"geo":{"@type":"GeoCoordinates","latitude":24.8965,"longitude":55.1614},"areaServed":[{"@type":"Country","name":"United Arab Emirates"},{"@type":"Country","name":"Saudi Arabia"},{"@type":"Country","name":"Qatar"}],"priceRange":"$$$"},{"@type":"WebSite","@id":"https://www.emittiv.com/#website","url":"https://www.emittiv.com","name":"emittiv - Sensory Design","publisher":{"@id":"https://www.emittiv.com/#organization"}}]}</scr' +
		'ipt>'}
</svelte:head>

<main>
	<TheSplash />
	<TheSensoryDesign side="order-1" />
	<TheStreams />
	<TheWhy side="order-3" />
	<TheHow side="order-1" />
	<TheWhere side="order-3" />
	<TheFeaturedProjects />
</main>
