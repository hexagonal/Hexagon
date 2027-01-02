import Contracts.Shared

namespace Dep.Schema
open Review
variable {n : Nat}

-- A formal field can have an independent invocation bit. The check is
-- pointwise on all specialisations, including the silent ones. This also
-- works for derived summaries referencing any number of formal positions.
def fitsEach (old new : Rule n) (limit : Env n) :=
  ∀ x, Slots.le x limit → new x → old x

theorem directSpecialises (old new : Rule n) (limit : Env n) :
    fitsEach old new limit ↔
    ∀ x, Slots.le x limit → compare (action (new x)) (action (old x)) := by
  simp only [fitsEach,constantAction]

-- Testing at the maximum alone is unsound even when the two maximum
-- effects coincide. It could leave an old-only result summary for a write.
theorem falsePromise :
    (allOn (n:=2) 0 = allOn (n:=2) 1) ∧
    ¬ fitsEach (fun x => x 0) (fun x => x 1) (allOn (n:=2)) := by
  refine ⟨rfl,fun h => ?_⟩
  exact Bool.false_ne_true (h (single 1) (fun _ _ => rfl) rfl)

-- In an independent pair the incoming action must be silent, unless a
-- richer contract connects the bits. Same formal input is a different case.
theorem independent (limit : Env 2) :
    fitsEach (fun x => x 0) (fun x => x 1) limit ↔ limit 1 = false := by
  constructor
  · intro h
    cases e : limit 1
    · rfl
    · apply False.elim
      apply Bool.false_ne_true
      have sub : Slots.le (single 1) limit := by
        intro i a
        simp [single] at a
        subst i
        exact e
      exact h _ sub rfl
  · intro e x sub a
    exact absurd (sub 1 a) (by simp [e])

theorem sameSource (f : Rule n) (limit : Env n) : fitsEach f f limit :=
  fun _ _ => id

theorem hush (f : Rule n) (limit : Env n) : fitsEach f (fun _ => false) limit :=
  fun _ _ h => False.elim (Bool.false_ne_true h)

theorem fixedWide (f : Rule n) (limit : Env n) : fitsEach (fun _ => true) f limit :=
  fun _ _ _ => rfl

-- Agreement at simultaneous maximum is insufficient.
-- The pointwise inclusion itself survives all domain-respecting substitutions.
theorem substEach {m : Nat} {old new : Rule n} {limit : Env n}
    (h : fitsEach old new limit) (σ : Env m → Env n) (cap' : Env m)
    (ok : ∀ y, Slots.le y cap' → Slots.le (σ y) limit) :
    fitsEach (old ∘ σ) (new ∘ σ) cap' :=
  fun y sub => h _ (ok y sub)

-- Inference for a list of expressions contributing to the same generic
-- coordinate. A stage freezes its accumulated interface at the call boundary.
structure Fixed (n : Nat) where
  field : Port n

def stage (row : Port n) (also : List (Port n)) : Fixed n :=
  ⟨gather row also⟩

def supply (k : Fixed n) (arg : Port n) : Option (Port n) :=
  if compare arg k.field then some k.field else none

-- Direct checking and staging agree on both success and the exact contract.
theorem stagedDirect (row arg : Port n) :
    supply (stage row []) arg =
      if compare arg row then some row else none := by rfl

theorem committed (row arg result : Port n) (also : List (Port n)) :
    supply (stage row also) arg = some result ↔
      under arg (gather row also) ∧ result = gather row also := by
  unfold supply stage
  simp only [comparison]
  split
  · next h => exact ⟨fun e => ⟨(comparison _ _).mp h,(Option.some.inj e).symm⟩,fun e => congrArg some e.2.symm⟩
  · next h => exact ⟨(fun e => nomatch e),fun e => False.elim (h ((comparison _ _).mpr e.1))⟩

-- A genuine first call can fix the old field on its own. A completed
-- group of several suppliers fixes their common interface instead.
theorem stageGap :
    supply (stage (action false) []) (action true) = none ∧
    supply (stage (action false) [action true]) (action true) =
      some (merge (action false) (action true)) := by
  constructor <;> rfl
end Dep.Schema

namespace Dep.Schema
open Review
variable {n : Nat}

-- When editing against fixed symbolic summaries, the schema test has
-- a greatest domain of independent permissions, or already fails at zero.
structure Edit (n : Nat) where
  old : Code n
  new : Code n

def permits (e : Edit n) (x : Env n) := !e.new.run x || e.old.run x

def limitFor (es : List (Edit n)) : Env n :=
  fun i => es.all fun e => permits e (single i)

theorem restrictLower (i : Fin n) (lim : Env n) (a : lim i) :
    Slots.le (single i) lim := by
  intro j h
  simp [single] at h
  exact h.symm ▸ a

theorem permitsIff (e : Edit n) (x : Env n) :
    permits e x ↔ (e.new.run x → e.old.run x) := by
  simp [permits]; grind

theorem exactLimits (es : List (Edit n)) (lim : Env n) :
    (∀ e ∈ es, fitsEach e.old.run e.new.run lim) ↔
    (∀ e ∈ es, permits e zero) ∧ Slots.le lim (limitFor es) := by
  constructor
  · intro good
    refine ⟨fun e mem => (permitsIff _ _).mpr
        (good e mem zero (by simp [Slots.le,zero])),?_⟩
    intro i v
    exact List.all_eq_true.mpr fun e mem =>
      (permitsIff _ _).mpr (good e mem _ (restrictLower i lim v))
  · rintro ⟨base,allowed⟩ e mem x sub hit
    rcases (run_iff _ _).mp hit with h | ⟨i,t,y⟩
    · have b := (permitsIff _ _).mp (base e mem) ((run_iff _ _).mpr (.inl h))
      exact monotone _ (codeAdd _) zero x (by simp [zero]) b
    · have atI := List.all_eq_true.mp (allowed i (sub i y)) e mem
      have v := (permitsIff _ _).mp atI
        ((run_iff _ _).mpr (.inr ⟨i,t,by simp [single]⟩))
      exact monotone _ (codeAdd _) _ x (restrictLower i x y) v

theorem greatestLimits (es : List (Edit n)) (base : ∀ e ∈ es, permits e zero) :
    (∀ e ∈ es, fitsEach e.old.run e.new.run (limitFor es)) ∧
    (∀ lim, (∀ e ∈ es, fitsEach e.old.run e.new.run lim) →
      Slots.le lim (limitFor es)) :=
  ⟨(exactLimits _ _).mpr ⟨base,fun _ h => h⟩,
   fun lim h => ((exactLimits es lim).mp h).2⟩

theorem noLimits (es : List (Edit n)) (bad : ∃ e ∈ es, permits e zero = false) :
    ¬ ∃ lim, ∀ e ∈ es, fitsEach e.old.run e.new.run lim := by
  rintro ⟨lim,h⟩
  obtain ⟨e,mem,z⟩ := bad
  have u := ((exactLimits es lim).mp h).1 e mem
  simp [z] at u

-- The intersection of these limits depends only on membership.
-- Repeating an equation changes nothing.
theorem membership (a b : List (Edit n)) (h : ∀ e, e ∈ a ↔ e ∈ b) :
    limitFor a = limitFor b := by
  funext i
  apply Bool.eq_iff_iff.mpr
  simp [limitFor,h]
end Dep.Schema
