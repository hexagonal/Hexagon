import Effects.Paths
/- Who may choose a slot's type, and what a maker could publish about it. One axis.
   A PRODUCER is a function put into the slot. A CONSUMER is a demand made of whatever
   comes out: the callbacks it will be handed, and the most it may do with them. -/
namespace Dep.Owner
open Dep.Review
variable {n : Nat}

theorem trans {a b c : Port n} (x : under a b) (y : under b c) : under a c :=
  ⟨fun i h => x.1 i (y.1 i h),fun e h r => y.2 e h (x.2 e (fun i v => y.1 i (h i v)) r)⟩

-- No search and no order. One slot type exists exactly when every producer fits every consumer.
theorem solvable (p : Port n) (ps qs : List (Port n)) :
    (∃ u, (under p u ∧ ∀ a ∈ ps, under a u) ∧ ∀ q ∈ qs, under u q) ↔
    ∀ q ∈ qs, under p q ∧ ∀ a ∈ ps, under a q := by
  constructor
  · rintro ⟨u,⟨h,k⟩,d⟩ q m
    exact ⟨trans h (d q m),fun a i => trans (k a i) (d q m)⟩
  · intro h
    exact ⟨gather p ps,(allProducers p _ ps).mp (self _),fun q m => (allProducers p q ps).mpr (h q m)⟩

theorem probes (f : Code n) (x : Env n) : f.run x ↔ f.run zero ∨ ∃ i, x i ∧ f.run (single i) := by
  rw [run_iff,run_iff]
  constructor
  · rintro (h|⟨i,a,b⟩)
    · exact .inl (.inl h)
    · exact .inr ⟨i,b,(run_iff _ _).mpr (.inr ⟨i,a,by simp [single]⟩)⟩
  · rintro ((h|⟨i,_,b⟩)|⟨i,a,b⟩)
    · exact .inl h
    · simp [zero] at b
    · rcases (run_iff _ _).mp b with h|⟨j,c,d⟩
      · exact .inl h
      · simp [single] at d; subst d; exact .inr ⟨_,c,a⟩

theorem fitsByProbe (p q : Port n) : under p q ↔ (∀ i, q.admits i → p.admits i) ∧
    (p.effect.run zero → q.effect.run zero) ∧
    ∀ i, q.admits i → p.effect.run (single i) → q.effect.run (single i) := by
  constructor
  · rintro ⟨a,b⟩
    exact ⟨a,b zero (by intro i h; simp [zero] at h),
      fun i h => b (single i) (by intro j e; simp [single] at e; subst e; exact h)⟩
  · rintro ⟨a,b,c⟩
    refine ⟨a,fun x ok h => ?_⟩
    rcases (probes p.effect x).mp h with h|⟨i,u,v⟩
    · exact (probes q.effect x).mpr (.inl (b h))
    · exact (probes q.effect x).mpr (.inr ⟨i,u,c i (ok i u) v⟩)
-- So rounding a slot is sound exactly while it stays under every consumer already present.
-- `mk` whose `put` runs its argument bare on `noop` demands silence there.
def bareOnNoop : Port 1 := ⟨zero,encode (fun _ => false)⟩
theorem roundOwned : under own saver ∧ under own bareOnNoop ∧ ¬ under saver bareOnNoop := by
  rw [← comparison,← comparison,← comparison]; decide

-- Row names. Two makers put the same `f => f!()` in a slot at different places in their
-- results. The slots behave alike for every capture, and comparing keys still refuses.
def elsewhere : Key := ⟨.localArg,[1,0],0,[]⟩
def mineToo := keyed root elsewhere second
theorem keysTooStrict : ¬ aligned mine mineToo ∧ ∀ g, sharedOK (bind mine g) (bind mineToo g) := by
  refine ⟨by decide,fun g => by cases g <;> decide⟩
end Dep.Owner
