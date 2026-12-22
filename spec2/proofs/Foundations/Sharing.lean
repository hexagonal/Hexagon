import Tuples.Append.Spines
namespace Authority.Sharing
open Visible Shape

def agreeOn (env : Types) (s u : Sub) := ∀ t ∈ env, act s t = act u t

def determined (ps : Equations) (env : Types) (t : Shape) :=
  ∀ s u, solves s ps → solves u ps → agreeOn env s u → act s t = act u t

def normal (σ : Sub) (env : Types) := env.map (act σ)
def protectedBy (σ : Sub) (env : Types) (t : Shape) :=
  fv (act σ t) ⊆ support (normal σ env)

theorem agreeTerm (s u : Sub) (t : Shape) :
    act s t = act u t ↔ ∀ i ∈ fv t, s i = u i := by
  induction t <;> simp_all [act,fv,or_imp,forall_and]

def MGU (ps : Equations) (σ : Sub) := solves σ ps ∧
  ∀ ρ, solves ρ ps → ∀ i, act ρ (σ i) = ρ i

theorem fixed (m : MGU ps σ) (h : solves s ps) (t : Shape) :
    act s (act σ t) = act s t := by
  rw [← comp, show act s ∘ σ = s from funext (m.2 s h)]

theorem post (h : solves σ ps) (u : Sub) : solves (act u ∘ σ) ps := by
  induction ps with
  | nil => trivial
  | cons p ps ih =>
    cases p
    simp only [solves,comp] at h ⊢
    exact ⟨congrArg (act u) h.1,ih h.2⟩

-- Semantic criterion, independent of unifier orientation or chosen
-- representative. No extra dependencies beyond first-order equations.
theorem criterion (m : MGU ps σ) (env : Types) (t : Shape) :
    protectedBy σ env t ↔ determined ps env t := by
  constructor
  · intro sub s u hs hu eq
    rw [← fixed m hs t,← fixed m hu t,agreeTerm]
    intro i hi
    obtain ⟨v,mem,f⟩ := List.mem_flatMap.mp (sub hi)
    obtain ⟨w,hw,rfl⟩ := List.mem_map.mp mem
    exact (agreeTerm _ _ _).mp
      ((fixed m hs w).trans ((eq w hw).trans (fixed m hu w).symm)) i f
  · intro det i hi
    let ρ : Sub := fun j => if j ∈ support (normal σ env) then hole j else atom 0
    have ok : unchanged (normal σ env) ρ :=
      (environment ..).mpr (fun j hj => by simp [ρ,hj])
    have eq : agreeOn env (act ρ ∘ σ) σ :=
      fun w hw => (comp ρ σ w).trans (ok _ (List.mem_map.mpr ⟨_,hw,rfl⟩))
    have keep := det _ _ (post m.1 ρ) m.1 eq
    rw [comp,exactSupport] at keep
    have := keep i hi
    by_cases k : i ∈ support (normal σ env)
    · exact k
    · simp [ρ,k] at this

theorem invariant (m : MGU ps σ) (n : MGU qs τ)
    (eq : ∀ ρ, solves ρ ps ↔ solves ρ qs) (env : Types) (t : Shape) :
    protectedBy σ env t ↔ protectedBy τ env t := by
  rw [criterion m,criterion n]
  simp only [determined,eq]

theorem grows (d : determined ps env t) (later : Equations) :
    determined (ps ++ later) env t := by
  intro s u hs hu
  exact d s u ((Append.joined ..).mp hs).1 ((Append.joined ..).mp hu).1

-- Uses of an ineligible monomorphic binding may settle its payload.
-- Unit is an example default, conditional on the separate eligibility
-- test. Here there is no outer type or result imposing any constraint.
def unitT := atom 0
def stringT := atom 1
def start := app (atom 2) (hole 0)
def useAt (a : Shape) : Equations := [(start, app (atom 2) a)]
theorem pending : ¬ determined [] [] start := by
  intro d
  have := d (fun _ => unitT) (fun _ => stringT) trivial trivial (by simp [agreeOn])
  simp [act,start,unitT,stringT] at this

theorem later : determined (useAt stringT) [] start ∧
    (∃ s, solves s (useAt stringT)) ∧
    (¬ ∃ s, solves s (useAt unitT ++ useAt stringT)) := by
  refine ⟨?_,⟨fun _ => stringT,by simp [useAt,start,solves,act,stringT]⟩,?_⟩
  · intro s u hs hu _
    simp [useAt,solves,act,start,stringT] at *
    grind
  · simp [useAt,solves,act,start,unitT,stringT]
    grind

-- A captured variable may become a composite. A fresh component of
-- that composite then belongs to the outside, even if made locally.
theorem nested : determined [(hole 1,start)] [hole 1] (hole 0) := by
  intro s u hs hu h
  have e := h _ (List.mem_singleton_self _)
  simp [solves,start,act] at *
  grind
end Authority.Sharing
