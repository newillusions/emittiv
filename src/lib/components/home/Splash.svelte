<script lang="ts">
	import HeroCanvas from './HeroCanvas.svelte';
</script>

<section class="screen content hero-section" id="home" data-label="Home">
	<HeroCanvas />
	<div class="container hero-content">
		<div class="split">
			<div>
				<img
					src="./img/logo.svg"
					class="animate fadeIn one half"
					alt="emittiv logo"
					height="475px"
					width="960px"
				/>
			</div>
			<div class="v-padding-1 f center middle hero-taglines">
				<h1 class="sr-only">Sensory Design for the Built Environment</h1>
				<span class="tagline animate fadeIn three"
					>make<span class="animate toSplash six">:</span></span
				>
				<span class="tagline animate fadeIn five">sense</span>
			</div>
		</div>
	</div>
</section>

<style>
	.hero-section {
		position: relative;
	}

	.hero-taglines {
		flex-wrap: wrap;
	}

	/* LCP: the tagline must not sit behind a multi-second fade delay (audit 2026-12-20) */
	.hero-taglines .tagline.animate {
		animation-duration: 0.8s;
		animation-delay: 0s;
	}

	.hero-taglines .tagline.animate.five {
		animation-delay: 0.4s;
	}

	.hero-taglines .toSplash.animate {
		animation-delay: 1.2s;
	}

	.hero-content {
		position: relative;
		z-index: 1;
	}
</style>
